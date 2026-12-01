// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Statistics, Cluster Alerts & Analytics Routes
// (routes/analytics.js)
// ─────────────────────────────────────────────────────────────────────────────

/** Computes open/resolved/escalated and Level 1–5 counts for an incident slice. */
function computeLevelCounts(incidents) {
    let open = 0, resolved = 0, escalated = 0;
    let level1 = 0, level2 = 0, level3 = 0, level4 = 0, level5 = 0;

    (incidents || []).forEach(inc => {
        const status = (inc.status || '').toLowerCase().trim();
        if (status === 'resolved')       resolved++;
        else if (status === 'escalated') escalated++;
        else                             open++;

        const m = (inc.matrix || '').toLowerCase();
        const lvl = parseInt(inc.level);
        if      (lvl === 5 || m.includes('level 5') || m.includes('critical')) level5++;
        else if (lvl === 4 || m.includes('level 4') || m.includes('serious'))  level4++;
        else if (lvl === 3 || m.includes('level 3') || m.includes('severe'))   level3++;
        else if (lvl === 2 || m.includes('level 2') || m.includes('moderate')) level2++;
        else if (lvl === 1 || m.includes('level 1') || m.includes('minor'))    level1++;
        else level1++;
    });

    return { open, resolved, escalated, level1, level2, level3, level4, level5 };
}

/** Shared stats block used by national (/api/stats) and school (/api/stats/school/:id) endpoints. */
function buildIncidentStatsPayload(incidents) {
    const counts = computeLevelCounts(incidents);
    return {
        totalIncidents:  incidents.length,
        openCases:       counts.open,
        resolvedCases:   counts.resolved,
        escalatedCases:  counts.escalated,
        level3Count:     counts.level3,
        level4Count:     counts.level4,
        level5Count:     counts.level5,
        levelCounts: {
            level1: counts.level1,
            level2: counts.level2,
            level3: counts.level3,
            level4: counts.level4,
            level5: counts.level5
        }
    };
}

/** Registers /api/stats*, /api/sync/pull, /api/alerts/clusters, and /api/analytics/* endpoints. */
function registerAnalyticsRoutes(app, ctx) {
    const {
        db,
        supabase,
        saveDb,
        enrichWithSchool,
        resolveIncidentLevel,
        getIncidentTimestampMs,
        sortIncidentsNewestFirst,
        normalizeBaseForm,
        isExcludedTestRecord,
        refreshFromSupabase,
        refreshIncidentsFromSupabase,
        refreshStudentsFromSupabase,
        mapIncidentRow,
        mapStudentRow,
        SEVERITY_WEIGHT_MATRIX,
        evaluateDecisionFactor
    } = ctx;

    // ── Stats & Manual Pull Routes ───────────────────────────────────────────

    // GET national stats (Ministry view)
    app.get('/api/stats', async (req, res) => {
        if (supabase) {
            try {
                const [
                    { data: liveInc, error: errInc },
                    { data: liveStu, error: errStu }
                ] = await Promise.all([
                    supabase.from('incidents').select('*'),
                    supabase.from('students').select('*')
                ]);

                if (!errInc && Array.isArray(liveInc)) db.incidents = liveInc.map(mapIncidentRow);
                if (!errStu && Array.isArray(liveStu)) db.students = liveStu.map(mapStudentRow);
                saveDb();
            } catch (e) {
                console.warn('[Supabase Stats Live Sync]:', e.message);
            }
        }

        const activeStudents = db.students.filter(s => (s.status || 'Active').toLowerCase() === 'active').length || db.students.length;
        const triage3Count = db.students.filter(s => parseInt(s.triageLevel, 10) === 3).length;

        res.json({
            ...buildIncidentStatsPayload(db.incidents),
            schoolCount:     db.schools.length,
            studentCount:    db.students.length,
            activeStudents:  activeStudents,
            triage3Students: triage3Count
        });
    });

    // Force refresh all tables directly from Supabase online database
    app.get('/api/sync/pull', async (req, res) => {
        try {
            await refreshFromSupabase();
            res.json({
                success: true,
                message: 'All tables successfully refreshed from online Supabase database',
                counts: {
                    schools: db.schools.length,
                    classes: db.classes.length,
                    users: db.users.length,
                    students: db.students.length,
                    incidents: db.incidents.length
                }
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // GET school-level stats
    app.get('/api/stats/school/:schoolId', (req, res) => {
        const { schoolId } = req.params;
        const school = db.schools.find(s => s.id === schoolId);

        if (!school) {
            return res.status(404).json({ error: 'School not found.' });
        }

        const schoolIncidents = db.incidents.filter(i => i.schoolId === schoolId);
        const schoolStudents  = db.students.filter(s => s.schoolId === schoolId);
        const schoolStaff     = db.users.filter(u => u.schoolId === schoolId);

        // Students at each triage level
        const triage = { 0: 0, 1: 0, 2: 0, 3: 0 };
        schoolStudents.forEach(s => { triage[s.triageLevel] = (triage[s.triageLevel] || 0) + 1; });

        res.json({
            schoolId,
            schoolName:     school.name,
            district:       school.district,
            ...buildIncidentStatsPayload(schoolIncidents),
            studentCount:   schoolStudents.length,
            staffCount:     schoolStaff.length,
            triageLevels:   triage
        });
    });

    // ── Ministry Group Cluster Alerts & Resolution Effectiveness Analytics ───

    /**
     * GET /api/alerts/clusters
     * Detects 3+ student cohort incident spikes within a rolling window (default 14 days)
     * and high-risk Tier 2/3 concentration clusters grouped by School + Form.
     */
    app.get('/api/alerts/clusters', async (req, res) => {
        await Promise.all([refreshIncidentsFromSupabase(), refreshStudentsFromSupabase()]);
        const windowDays = Math.max(1, parseInt(req.query.windowDays || '14', 10) || 14);
        const minStudents = Math.max(2, parseInt(req.query.minStudents || '3', 10) || 3);
        const filterSchoolId = req.query.schoolId ? String(req.query.schoolId).trim() : null;
        const now = Date.now();
        const windowMs = windowDays * 24 * 60 * 60 * 1000;

        const cleanIncidents = (db.incidents || []).filter(i => !isExcludedTestRecord(i)).map(enrichWithSchool);
        const scopedIncidents = filterSchoolId ? cleanIncidents.filter(i => i.schoolId === filterSchoolId) : cleanIncidents;
        const cleanStudents = (db.students || []).filter(s => !isExcludedTestRecord(s)).map(enrichWithSchool);
        const scopedStudents = filterSchoolId ? cleanStudents.filter(s => s.schoolId === filterSchoolId) : cleanStudents;
        const effIncidentLevel = (inc) => Math.max(
            resolveIncidentLevel(inc.level, inc.matrix),
            resolveIncidentLevel(null, inc.matrix)
        );

        const buildCohortDetails = (schoolId, schoolName, formLabel, studentsMap) => {
            const schoolNameLow = (schoolName || '').toLowerCase().trim();
            const studentRecords = [];
            const allMatchedIncidents = [];
            const seenIncKeys = new Set();

            studentsMap.forEach((stuName, stuKey) => {
                const targetNameLow = String(stuName || '').toLowerCase().trim();
                const stu = cleanStudents.find(s =>
                    (!schoolId || s.schoolId === schoolId || (schoolNameLow && (s.school || '').toLowerCase().trim() === schoolNameLow)) &&
                    (
                        (s.id && String(s.id).toLowerCase() === stuKey) ||
                        (s.name && s.name.toLowerCase().trim() === targetNameLow) ||
                        (s.name && s.name.toLowerCase().trim() === stuKey)
                    )
                ) || null;

                const canonicalNameLow = String(stu ? stu.name : stuName).toLowerCase().trim();
                const stuIncidents = sortIncidentsNewestFirst(scopedIncidents.filter(inc => {
                    const incSchLow = (inc.school || '').toLowerCase().trim();
                    const matchesSchool = (inc.schoolId === schoolId) || !inc.schoolId || (schoolNameLow && incSchLow === schoolNameLow);
                    if (!matchesSchool) return false;
                    if (stu && inc.studentId && inc.studentId === stu.id) return true;
                    return (inc.studentName || '').toLowerCase().trim() === canonicalNameLow;
                }));

                stuIncidents.forEach(inc => {
                    const k = inc.id || inc.incidentId;
                    if (k && seenIncKeys.has(k)) return;
                    if (k) seenIncKeys.add(k);
                    allMatchedIncidents.push(inc);
                });

                studentRecords.push({
                    studentId: stu ? stu.id : null,
                    studentNumber: stu ? (stu.studentNumber || stu.id) : null,
                    name: stu ? stu.name : stuName,
                    form: stu ? (stu.form || formLabel) : formLabel,
                    classId: stu ? (stu.classId || null) : null,
                    triageLevel: stu ? parseInt(stu.triageLevel || 0, 10) : 0,
                    recordedIncidentCount: stu ? parseInt(stu.incidentCount || 0, 10) : stuIncidents.length,
                    incidents: stuIncidents
                });
            });

            const sortedIncidents = sortIncidentsNewestFirst(allMatchedIncidents);
            const maxIncidentLevel = sortedIncidents.reduce((mx, inc) => Math.max(mx, effIncidentLevel(inc)), 0);
            return {
                studentIds: studentRecords.map(sr => sr.studentId).filter(Boolean),
                studentRecords,
                incidents: sortedIncidents,
                loggedIncidentCount: sortedIncidents.length,
                maxIncidentLevel
            };
        };

        const cohortBuckets = new Map();
        const schoolBuckets = new Map();

        scopedIncidents.forEach(inc => {
            const ts = getIncidentTimestampMs(inc);
            if (!ts || (now - ts) > windowMs || ts > now + 86400000) return;

            const schId = inc.schoolId || 'sch_001';
            const formLabel = normalizeBaseForm(inc.form);
            const stuKey = String(inc.studentId || inc.studentName || '').toLowerCase().trim();
            if (!stuKey) return;
            const stuName = inc.studentName || stuKey;
            const lvl = effIncidentLevel(inc);

            const addToBucket = (map, key, formName) => {
                if (!map.has(key)) {
                    map.set(key, {
                        schoolId: schId,
                        school: inc.school,
                        district: inc.district,
                        form: formName,
                        students: new Map(),
                        incidentCount: 0,
                        maxLevel: 0
                    });
                }
                const b = map.get(key);
                b.students.set(stuKey, stuName);
                b.incidentCount++;
                if (lvl > b.maxLevel) b.maxLevel = lvl;
            };

            addToBucket(cohortBuckets, `${schId}|${formLabel}`, formLabel);
            addToBucket(schoolBuckets, schId, 'All Forms');
        });

        const alerts = [];
        const alertedSchools = new Set();

        cohortBuckets.forEach((b, key) => {
            if (b.students.size >= minStudents) {
                alertedSchools.add(b.schoolId);
                const severity = (b.maxLevel >= 4 || b.students.size >= 5) ? 'CRITICAL' : 'HIGH';
                const details = buildCohortDetails(b.schoolId, b.school, b.form, b.students);
                alerts.push({
                    id: `alert_spike_${key.replace(/[^a-z0-9]/gi, '_')}`,
                    severity,
                    alertType: `${windowDays}-Day Cohort Incident Spike`,
                    schoolId: b.schoolId,
                    school: b.school,
                    district: b.district,
                    form: b.form,
                    studentCount: b.students.size,
                    students: Array.from(b.students.values()),
                    studentIds: details.studentIds,
                    studentRecords: details.studentRecords,
                    incidents: details.incidents,
                    loggedIncidentCount: details.loggedIncidentCount,
                    incidentCount: b.incidentCount,
                    maxLevel: Math.max(b.maxLevel, details.maxIncidentLevel),
                    recommendedAction: severity === 'CRITICAL'
                        ? `Deploy SSSD & District Guidance intervention team to ${b.school} (${b.form})`
                        : `Notify Principal & schedule targeted ${b.form} restorative assembly at ${b.school}`
                });
            }
        });

        // School-wide recent spike fallback when >= minStudents across forms in one school
        schoolBuckets.forEach((b, schId) => {
            if (!alertedSchools.has(schId) && b.students.size >= minStudents) {
                const severity = (b.maxLevel >= 4 || b.students.size >= 5) ? 'CRITICAL' : 'HIGH';
                const details = buildCohortDetails(b.schoolId, b.school, 'Multiple Forms', b.students);
                alerts.push({
                    id: `alert_school_${schId}`,
                    severity,
                    alertType: `${windowDays}-Day School-Wide Cluster`,
                    schoolId: b.schoolId,
                    school: b.school,
                    district: b.district,
                    form: 'Multiple Forms',
                    studentCount: b.students.size,
                    students: Array.from(b.students.values()),
                    studentIds: details.studentIds,
                    studentRecords: details.studentRecords,
                    incidents: details.incidents,
                    loggedIncidentCount: details.loggedIncidentCount,
                    incidentCount: b.incidentCount,
                    maxLevel: Math.max(b.maxLevel, details.maxIncidentLevel),
                    recommendedAction: `Coordinate Principal & Dean cohort review across ${b.school}`
                });
            }
        });

        // Active High-Risk Tier 2/3 Cohort Clusters (from students + open Level 3-5 incidents)
        const highRiskBuckets = new Map();

        scopedStudents.forEach(st => {
            const schId = st.schoolId || 'sch_001';
            const formLabel = normalizeBaseForm(st.form);
            const stuKey = String(st.id || st.name || '').toLowerCase().trim();
            const hasOpenHighInc = scopedIncidents.some(i =>
                ((i.studentId && i.studentId === st.id) || (i.studentName || '').toLowerCase().trim() === (st.name || '').toLowerCase().trim()) &&
                (i.status || '').toLowerCase() !== 'resolved' &&
                effIncidentLevel(i) >= 3
            );
            if ((parseInt(st.triageLevel || 0, 10) >= 2) || hasOpenHighInc) {
                const key = `${schId}|${formLabel}`;
                if (!highRiskBuckets.has(key)) {
                    highRiskBuckets.set(key, {
                        schoolId: schId, school: st.school, district: st.district, form: formLabel,
                        students: new Map(), incidentCount: 0, maxLevel: hasOpenHighInc ? 3 : 2
                    });
                }
                const b = highRiskBuckets.get(key);
                b.students.set(stuKey, st.name);
                b.incidentCount += parseInt(st.incidentCount || 1, 10);
            }
        });

        highRiskBuckets.forEach((b, key) => {
            if (b.students.size >= minStudents && !cohortBuckets.has(key)) {
                const details = buildCohortDetails(b.schoolId, b.school, b.form, b.students);
                const effMaxLevel = Math.max(b.maxLevel, details.maxIncidentLevel);
                const severity = effMaxLevel >= 4 || b.students.size >= 5 ? 'CRITICAL' : 'HIGH';
                alerts.push({
                    id: `alert_triage_${key.replace(/[^a-z0-9]/gi, '_')}`,
                    severity,
                    alertType: 'High-Risk Tier 2/3 Cohort Cluster',
                    schoolId: b.schoolId,
                    school: b.school,
                    district: b.district,
                    form: b.form,
                    studentCount: b.students.size,
                    students: Array.from(b.students.values()),
                    studentIds: details.studentIds,
                    studentRecords: details.studentRecords,
                    incidents: details.incidents,
                    loggedIncidentCount: details.loggedIncidentCount,
                    incidentCount: b.incidentCount,
                    maxLevel: effMaxLevel,
                    recommendedAction: `Assign SSSD counselor cohort support to ${b.school} (${b.form})`
                });
            }
        });

        alerts.sort((a, b) => {
            if (a.severity !== b.severity) return a.severity === 'CRITICAL' ? -1 : 1;
            return b.studentCount - a.studentCount || b.incidentCount - a.incidentCount;
        });

        res.json({ success: true, windowDays, minStudents, alertCount: alerts.length, alerts });
    });

    /**
     * GET /api/analytics/resolution-effectiveness
     * Evaluates Disciplinary Action Protocols and Clinical Interventions by:
     * Resolution Rate, 30-Day Non-Recidivism (Re-Offense Rate), and Average Risk Score Drop.
     */
    app.get('/api/analytics/resolution-effectiveness', async (req, res) => {
        await refreshIncidentsFromSupabase();
        const filterSchoolId = req.query.schoolId ? String(req.query.schoolId).trim() : null;
        const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

        const allCleanIncidents = (db.incidents || []).filter(i => !isExcludedTestRecord(i));
        const scopedIncidents = filterSchoolId
            ? allCleanIncidents.filter(i => i.schoolId === filterSchoolId)
            : allCleanIncidents;
        const scopedInterventions = (db.interventions || []).filter(iv =>
            !isExcludedTestRecord(iv) && (!filterSchoolId || iv.schoolId === filterSchoolId)
        );

        // Pre-index sorted incident timestamps per student key (both ID and normalized name) for 30-day recidivism check
        const stuTimestamps = new Map();
        const stuIncidentsMap = new Map();
        const indexStudentIncident = (key, ts, inc) => {
            if (!key) return;
            if (!stuTimestamps.has(key)) stuTimestamps.set(key, []);
            if (ts > 0) stuTimestamps.get(key).push(ts);
            if (!stuIncidentsMap.has(key)) stuIncidentsMap.set(key, []);
            stuIncidentsMap.get(key).push(inc);
        };

        allCleanIncidents.forEach(inc => {
            const ts = getIncidentTimestampMs(inc);
            if (inc.studentId) indexStudentIncident(String(inc.studentId).toLowerCase(), ts, inc);
            if (inc.studentName) indexStudentIncident(String(inc.studentName).toLowerCase().trim(), ts, inc);
        });

        const hasReoffenseWithin30Days = (stuId, stuName, t0) => {
            if (!t0) return false;
            const keys = [];
            if (stuId) keys.push(String(stuId).toLowerCase());
            if (stuName) keys.push(String(stuName).toLowerCase().trim());
            for (const k of keys) {
                const list = stuTimestamps.get(k) || [];
                if (list.some(t1 => t1 > t0 && (t1 - t0) <= THIRTY_DAYS_MS)) return true;
            }
            return false;
        };

        // Group disciplinary actions (ignore 'Under Review' unless no concrete actions exist)
        const concreteActions = scopedIncidents.filter(i => i.action && i.action.trim() && i.action.trim().toLowerCase() !== 'under review');
        const actionSource = concreteActions.length > 0 ? concreteActions : scopedIncidents;

        const methodMap = new Map();
        const ensureBucket = (name, category) => {
            const key = `${category}|${name}`;
            if (!methodMap.has(key)) {
                methodMap.set(key, { name, category, totalCases: 0, resolvedCases: 0, reoffenseCount: 0, riskDropSum: 0 });
            }
            return methodMap.get(key);
        };

        actionSource.forEach(inc => {
            const actionName = (inc.action || 'Under Review').trim();
            const b = ensureBucket(actionName, 'Disciplinary Protocol');
            b.totalCases++;
            const isResolved = (inc.status || '').toLowerCase() === 'resolved';
            if (isResolved) b.resolvedCases++;

            const t0 = getIncidentTimestampMs(inc);
            const reoffended = hasReoffenseWithin30Days(inc.studentId, inc.studentName, t0);
            if (reoffended) b.reoffenseCount++;

            // Risk reduction achieved when resolved without re-offense (1.25x open -> 0.80x resolved = 0.45 * W_level)
            const lvl = resolveIncidentLevel(inc.level, inc.matrix);
            const w = (SEVERITY_WEIGHT_MATRIX[lvl] && SEVERITY_WEIGHT_MATRIX[lvl].weight) || 1;
            if (isResolved && !reoffended) b.riskDropSum += w * 0.45;
        });

        // Also evaluate Clinical / Guidance Interventions
        scopedInterventions.forEach(iv => {
            const typeName = (iv.type || 'Guidance Counseling').trim();
            const b = ensureBucket(typeName, 'Clinical / Guidance');
            b.totalCases++;
            const outLow = (iv.outcome || '').toLowerCase();
            const isResolved = outLow === 'resolved' || outLow === 'stabilized' || outLow === 'completed';
            if (isResolved) b.resolvedCases++;

            const t0 = Date.parse(iv.createdAt || '') || 0;
            const reoffended = hasReoffenseWithin30Days(iv.studentId, iv.studentName, t0);
            if (reoffended) b.reoffenseCount++;

            const stuKey = String(iv.studentId || iv.studentName || '').toLowerCase().trim();
            const currentScore = evaluateDecisionFactor(stuIncidentsMap.get(stuKey) || []).score;
            const entryScore = Number(iv.riskScoreAtEntry || 0);
            if (entryScore > 0) {
                b.riskDropSum += Math.max(0, entryScore - currentScore);
            } else if (isResolved && !reoffended) {
                b.riskDropSum += 3.0;
            }
        });

        const methods = Array.from(methodMap.values()).map(m => {
            const resolutionRate = Math.round((m.resolvedCases / m.totalCases) * 100);
            const reoffenseRate30d = Math.round((m.reoffenseCount / m.totalCases) * 100);
            const nonRecidivismRate30d = 100 - reoffenseRate30d;
            const avgRiskDrop = Math.round((m.riskDropSum / m.totalCases) * 10) / 10;
            const effectivenessScore = Math.min(100, Math.max(0, Math.round(
                0.50 * nonRecidivismRate30d +
                0.35 * resolutionRate +
                0.15 * Math.min(100, Math.round(avgRiskDrop * 12))
            )));

            return {
                name: m.name,
                category: m.category,
                totalCases: m.totalCases,
                resolvedCases: m.resolvedCases,
                resolutionRate,
                reoffenseCount: m.reoffenseCount,
                reoffenseRate30d,
                nonRecidivismRate30d,
                avgRiskDrop,
                effectivenessScore
            };
        });

        methods.sort((a, b) => b.effectivenessScore - a.effectivenessScore || b.totalCases - a.totalCases);

        res.json({
            success: true,
            totalEvaluated: methods.reduce((sum, m) => sum + m.totalCases, 0),
            topMethod: methods[0] || null,
            methods
        });
    });
}

module.exports = { registerAnalyticsRoutes };
