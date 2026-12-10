// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Incident Routes (routes/incidents.js)
// Handles incident queries, newest-first sorting, RBAC checks, CRUD, and sync.
// ─────────────────────────────────────────────────────────────────────────────

/** Registers /api/incidents* endpoints onto the Express app. */
function registerIncidentRoutes(app, ctx) {
    const {
        db,
        supabase,
        saveDb,
        broadcastSseEvent,
        enrichWithSchool,
        normalizeIncidentStatus,
        resolveIncidentLevel,
        sortIncidentsNewestFirst,
        refreshIncidentsFromSupabase
    } = ctx;

    // GET all incidents (Ministry / Principal overview, newest-first)
    app.get('/api/incidents', async (req, res) => {
        await refreshIncidentsFromSupabase();
        res.json(sortIncidentsNewestFirst((db.incidents || []).map(enrichWithSchool)));
    });

    // GET incidents logged by a specific teacher (newest-first)
    app.get('/api/incidents/by-teacher/:teacherId', async (req, res) => {
        await refreshIncidentsFromSupabase();
        const { teacherId } = req.params;
        const results = db.incidents.filter(i => i.loggedById === teacherId);
        res.json(sortIncidentsNewestFirst(results.map(enrichWithSchool)));
    });

    // GET all incidents for a school (newest-first, matching schoolId or school name)
    app.get('/api/incidents/by-school/:schoolId', async (req, res) => {
        await refreshIncidentsFromSupabase();
        const { schoolId } = req.params;
        const schObj = (db.schools || []).find(s => s.id === schoolId);
        const schNameLow = schObj ? (schObj.name || '').toLowerCase() : '';
        const results = db.incidents.filter(i =>
            i.schoolId === schoolId ||
            (schNameLow && (i.school || '').toLowerCase() === schNameLow)
        );
        res.json(sortIncidentsNewestFirst(results.map(enrichWithSchool)));
    });

    // GET incidents for a specific class (newest-first)
    app.get('/api/incidents/by-class/:classId', async (req, res) => {
        await refreshIncidentsFromSupabase();
        const { classId } = req.params;
        const results = db.incidents.filter(i => i.classId === classId);
        res.json(sortIncidentsNewestFirst(results.map(enrichWithSchool)));
    });

    // POST /api/incidents/by-forms – incidents for specific forms at a school
    // (Uses POST so forms[] array can be sent in the request body)
    app.post('/api/incidents/by-forms', (req, res) => {
        const { schoolId, forms } = req.body;

        if (!schoolId || !Array.isArray(forms) || forms.length === 0) {
            return res.status(400).json({ error: 'schoolId and a non-empty forms array are required.' });
        }

        const results = db.incidents.filter(i =>
            i.schoolId === schoolId && forms.includes(i.form)
        );
        res.json(results);
    });

    // POST – log a new incident
    app.post('/api/incidents', async (req, res) => {
        try {
            const {
                studentName, student, studentId, classId, form, schoolId, school,
                district, matrix, level, action, description, loggedById, loggedBy,
                status, incidentId
            } = req.body;

            const resolvedName   = studentName || student;
            const resolvedClass  = classId     || '';
            const matchedSchoolObj = !schoolId && school
                ? (db.schools || []).find(s => (s.name || '').toLowerCase() === String(school).trim().toLowerCase())
                : null;
            const resolvedSchool = schoolId || (matchedSchoolObj ? matchedSchoolObj.id : '');
            const resolvedLogger = loggedById  || 'usr_ministry_01';

            if (!resolvedName) {
                return res.status(400).json({
                    error: 'Student name is required.'
                });
            }

            const normStatus = normalizeIncidentStatus(status);
            const clampedLevel = resolveIncidentLevel(level, matrix);

            const loggerUser = db.users.find(u => u.id === resolvedLogger);
            const actorRole = (req.body.loggedByRole || (loggerUser && loggerUser.role) || '').toLowerCase();
            if (actorRole === 'teacher' && clampedLevel > 2) {
                return res.status(403).json({
                    error: 'RBAC Restriction: Classroom Teachers may only log Level 1 and Level 2 infractions. Escalate Level 3–5 incidents to the Dean of Discipline or Principal.'
                });
            }

            const newInc = {
                id:          req.body.id || ('inc_' + Date.now()),
                incidentId:  incidentId || `#INC-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
                studentId:   studentId   || null,
                studentName: resolvedName,
                classId:     resolvedClass || 'General',
                form:        form       || '',
                schoolId:    resolvedSchool || 'sch_001',
                school:      school     || '',
                district:    district   || '',
                matrix:      matrix     || `Level ${clampedLevel} Matrix`,
                level:       clampedLevel,
                weight:      req.body.weight !== undefined ? Number(req.body.weight) : undefined,
                action:      action     || 'Under Review',
                description: description || '',
                status:      normStatus,
                loggedById:  resolvedLogger,
                loggedBy:    loggedBy   || 'Staff Member',
                date:        req.body.date || new Date().toLocaleDateString('en-TT', {
                                 month: 'short', day: 'numeric', year: 'numeric'
                             }),
                createdAt:   req.body.createdAt || new Date().toISOString()
            };

            // Match student in students collection (exact ID, studentNumber, or case-insensitive name)
            const cleanName = resolvedName.toLowerCase().trim();
            const stu = db.students.find(s =>
                (newInc.studentId && (s.id === newInc.studentId || s.studentNumber === newInc.studentId)) ||
                (s.name && s.name.toLowerCase().trim() === cleanName)
            ) || db.students.find(s => s.name && cleanName.includes(s.name.toLowerCase()));

            if (stu) {
                newInc.studentId = stu.id;
                newInc.studentName = stu.name;
                if (!resolvedSchool && stu.schoolId) newInc.schoolId = stu.schoolId;
                if (!form && stu.form) newInc.form = stu.form;
                if (!resolvedClass && stu.classId) newInc.classId = stu.classId;

                stu.incidentCount = (stu.incidentCount || 0) + 1;
                if (stu.incidentCount >= 6)      stu.triageLevel = 3;
                else if (stu.incidentCount >= 4) stu.triageLevel = 2;
                else if (stu.incidentCount >= 2) stu.triageLevel = 1;
                else                             stu.triageLevel = 0;

                if (supabase) {
                    try {
                        await supabase.from('students').update({
                            incident_count: stu.incidentCount,
                            triage_level: stu.triageLevel
                        }).eq('id', stu.id);
                    } catch (sErr) {
                        console.warn('[Supabase Sync] Student count sync notice:', sErr.message);
                    }
                }
            }

            const existingIncIdx = db.incidents.findIndex(i => i.id === newInc.id);
            if (existingIncIdx !== -1) db.incidents[existingIncIdx] = newInc;
            else db.incidents.unshift(newInc);
            saveDb();

            // Push to online Supabase database
            if (supabase) {
                try {
                    const { error: sbErr } = await supabase.from('incidents').upsert({
                        id: newInc.id,
                        incident_id: newInc.incidentId,
                        student_id: newInc.studentId || null,
                        student_name: newInc.studentName,
                        class_id: newInc.classId || null,
                        form: newInc.form || null,
                        school_id: newInc.schoolId || null,
                        school: newInc.school || null,
                        district: newInc.district || null,
                        matrix: newInc.matrix || null,
                        level: parseInt(newInc.level || 1),
                        action: newInc.action || null,
                        description: newInc.description || null,
                        status: newInc.status,
                        logged_by_id: newInc.loggedById || null,
                        logged_by: newInc.loggedBy || null,
                        date: newInc.date || null,
                        created_at: newInc.createdAt
                    });
                    if (sbErr) console.warn('[Supabase Sync] Incident upsert notice:', sbErr.message);
                    else console.log(`[Supabase Sync] Incident ${newInc.incidentId} upserted to online Supabase database ✓`);
                } catch (err) {
                    console.warn('[Supabase Sync] Incident upsert error:', err.message);
                }
            }

            console.log(`[Incident] ${newInc.incidentId} logged for ${newInc.studentName} by ${newInc.loggedBy} -> status: ${newInc.status}`);
            broadcastSseEvent('incidents', { id: newInc.id, action: 'INSERT' });
            res.status(201).json({ success: true, incident: newInc });
        } catch (err) {
            console.error('Log incident error:', err);
            res.status(500).json({ error: 'Failed to log incident: ' + err.message });
        }
    });

    // UPDATE an existing incident (PUT & PATCH /api/incidents/:id)
    async function updateIncidentHandler(req, res) {
        try {
            const { id } = req.params;
            const updates = req.body || {};

            const idx = db.incidents.findIndex(i => i.id === id || i.incidentId === id);
            if (idx === -1) {
                return res.status(404).json({ error: 'Incident not found' });
            }

            const existing = db.incidents[idx];

            // Allowed updatable fields
            if (updates.status !== undefined) {
                existing.status = normalizeIncidentStatus(updates.status);
                if (existing.status === 'Resolved' && !existing.resolvedAt) {
                    existing.resolvedAt = new Date().toISOString();
                }
            }
            if (updates.action !== undefined) existing.action = updates.action;
            if (updates.description !== undefined) existing.description = updates.description;
            if (updates.matrix !== undefined) existing.matrix = updates.matrix;
            if (updates.level !== undefined) existing.level = parseInt(updates.level) || existing.level;
            if (updates.school !== undefined) existing.school = updates.school;
            if (updates.district !== undefined) existing.district = updates.district;
            if (updates.studentName !== undefined) existing.studentName = updates.studentName;
            if (updates.form !== undefined) existing.form = updates.form;
            existing.updatedAt = new Date().toISOString();

            saveDb();

            // Sync update to Supabase
            if (supabase) {
                try {
                    const { error: sErr } = await supabase.from('incidents').update({
                        status: existing.status,
                        action: existing.action,
                        description: existing.description,
                        matrix: existing.matrix,
                        level: parseInt(existing.level || 1),
                        school: existing.school,
                        district: existing.district,
                        student_name: existing.studentName,
                        form: existing.form
                    }).eq('id', existing.id);
                    if (sErr) console.warn('[Supabase Update] Error syncing to Supabase:', sErr.message);
                    else console.log(`[Supabase Update] Incident ${existing.incidentId} updated in online Supabase database ✓`);
                } catch (sErr) {
                    console.warn('[Supabase Update] Error syncing to Supabase:', sErr.message);
                }
            }

            console.log(`[Incident] Updated incident ${existing.incidentId} (${existing.id}) -> status: ${existing.status}`);
            broadcastSseEvent('incidents', { id: existing.id, action: 'UPDATE' });
            res.json({ success: true, incident: existing });
        } catch (err) {
            console.error('Update incident error:', err);
            res.status(500).json({ error: 'Failed to update incident: ' + err.message });
        }
    }

    app.put('/api/incidents/:id', updateIncidentHandler);
    app.patch('/api/incidents/:id', updateIncidentHandler);

    // DELETE an incident (DELETE /api/incidents/:id)
    app.delete('/api/incidents/:id', async (req, res) => {
        try {
            const { id } = req.params;
            const idx = db.incidents.findIndex(i => i.id === id || i.incidentId === id);
            let removed = null;

            if (idx !== -1) {
                removed = db.incidents.splice(idx, 1)[0];
                saveDb();
            } else if (supabase) {
                // Fallback to Supabase in case an initial/realtime cache refresh overwrote db.incidents mid-flight
                const { data: sbMatches } = await supabase.from('incidents')
                    .select('*')
                    .or(`id.eq.${id},incident_id.eq.${id}`)
                    .limit(1);
                if (sbMatches && sbMatches.length > 0) {
                    removed = { id: sbMatches[0].id, incidentId: sbMatches[0].incident_id };
                }
            }

            if (!removed) {
                return res.status(404).json({ error: 'Incident not found' });
            }

            // Delete from Supabase
            if (supabase) {
                try {
                    const { error: sErr } = await supabase.from('incidents')
                        .delete()
                        .eq('id', removed.id);
                    if (sErr) console.warn('[Supabase Delete] Error deleting from Supabase:', sErr.message);
                    else console.log(`[Supabase Delete] Incident ${removed.incidentId} deleted from online Supabase database ✓`);
                } catch (sErr) {
                    console.warn('[Supabase Delete] Error deleting from Supabase:', sErr.message);
                }
            }

            console.log(`[Incident] Deleted incident ${removed.incidentId} (${removed.id})`);
            broadcastSseEvent('incidents', { id: removed.id, action: 'DELETE' });
            res.json({ success: true, message: 'Incident successfully deleted', incident: removed });
        } catch (err) {
            console.error('Delete incident error:', err);
            res.status(500).json({ error: 'Failed to delete incident: ' + err.message });
        }
    });
}

module.exports = { registerIncidentRoutes };
