const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');
const {
    SEVERITY_WEIGHT_MATRIX,
    TRIAGE_THRESHOLDS,
    evaluateDecisionFactor
} = require('./config/matrixWeights');
const { registerAuthRoutes } = require('./routes/auth');
const { registerIncidentRoutes } = require('./routes/incidents');
const { registerStudentRoutes } = require('./routes/students');
const { registerAcademicRoutes } = require('./routes/academics');
const { registerAnalyticsRoutes } = require('./routes/analytics');

// ─────────────────────────────────────────────────────────────────────────────
// 1. Supabase Initialization
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://wrumedevccqkopguaxdi.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_KEY || 'sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH';
let supabase = null;

try {
    supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
    console.log(`[Supabase] Client initialized for: ${SUPABASE_URL}`);
} catch (err) {
    console.warn('[Supabase] Initialization notice:', err.message);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Persistent Local Storage (fs-based, auto-persisted to data/database.json)
// ─────────────────────────────────────────────────────────────────────────────
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE  = path.join(DATA_DIR, 'database.json');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

/**
 * Loads the database from disk. If the file is missing or corrupt,
 * a safe empty scaffold is returned so the server still starts.
 */
function loadDb() {
    if (fs.existsSync(DB_FILE)) {
        try {
            return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        } catch (e) {
            console.error('[DB] Error reading database.json, falling back to empty scaffold:', e.message);
        }
    }

    // Minimal scaffold – the real seed data lives in database.json
    const scaffold = {
        schools:        [],
        classes:        [],
        students:       [],
        users:          [],
        incidents:      [],
        attendanceLogs: [],
        interventions:  []
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(scaffold, null, 2), 'utf8');
    return scaffold;
}

/**
 * Persists the in-memory database back to disk.
 * Called after every write operation (signup, new incident, etc.).
 */
function saveDb() {
    const diskSnapshot = { ...db, attendanceLogs: [] };
    fs.writeFileSync(DB_FILE, JSON.stringify(diskSnapshot, null, 2), 'utf8');
}

// In-memory cache synced directly from Supabase with disk backup
let db = loadDb();

// ─────────────────────────────────────────────────────────────────────────────
// 2a. Shared Supabase Row Mappers & School Enrichment Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Normalizes incident status strings into 'Open', 'Resolved', or 'Escalated'. */
function normalizeIncidentStatus(status) {
    const s = (status || '').toLowerCase().trim();
    if (s === 'resolved') return 'Resolved';
    if (s === 'escalated') return 'Escalated';
    return 'Open';
}

/** Resolves numeric severity level (1–5) from explicit level or matrix label. */
function resolveIncidentLevel(level, matrix) {
    const m = (matrix || '').toLowerCase();
    const inferred = m.includes('5') || m.includes('critical') ? 5
        : m.includes('4') || m.includes('serious')  ? 4
        : m.includes('3') || m.includes('severe')   ? 3
        : m.includes('2') || m.includes('moderate') ? 2 : 1;
    const parsed = parseInt(level || inferred, 10) || 1;
    return Math.max(1, Math.min(5, parsed));
}

const mapSchoolRow = (s) => ({ id: s.id, name: s.name, type: s.type, district: s.district, principal: s.principal, forms: s.forms || [], classes: s.classes || [], address: s.address });
const mapClassRow = (c) => ({ id: c.id, schoolId: c.school_id, label: c.label, form: c.form, teacherId: c.teacher_id });
const mapUserRow = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, schoolId: u.school_id, subjects: u.subjects || [], assignedClassIds: u.assigned_class_ids || [], coversForms: u.covers_forms || [], deanCoverage: u.dean_coverage, passwordHash: u.password_hash, createdAt: u.created_at });
const mapStudentRow = (st) => ({
    id: st.id, studentNumber: st.student_number, name: st.name, firstName: st.first_name, lastName: st.last_name,
    classId: st.class_id, schoolId: st.school_id, form: st.form, incidentCount: st.incident_count || 0,
    triageLevel: st.triage_level || 0, attendance: (st.attendance !== undefined && st.attendance !== null) ? st.attendance : 95,
    gpa: (st.gpa !== undefined && st.gpa !== null) ? Number(st.gpa) : null,
    courseFailures: (st.course_failures !== undefined && st.course_failures !== null) ? parseInt(st.course_failures, 10) : null,
    status: st.status || 'Active'
});
const mapIncidentRow = (inc) => ({
    id: inc.id, incidentId: inc.incident_id, studentId: inc.student_id, studentName: inc.student_name,
    classId: inc.class_id, form: inc.form, schoolId: inc.school_id, school: inc.school, district: inc.district,
    matrix: inc.matrix, level: parseInt(inc.level || 1, 10),
    weight: (inc.weight !== undefined && inc.weight !== null) ? Number(inc.weight) : undefined,
    action: inc.action, description: inc.description,
    status: normalizeIncidentStatus(inc.status), loggedById: inc.logged_by_id, loggedBy: inc.logged_by,
    date: inc.date, createdAt: inc.created_at, resolvedAt: inc.resolved_at || inc.resolvedAt || null
});

/** Extracts an epoch ms timestamp for reliable newest-first ordering. */
function getIncidentTimestampMs(inc) {
    if (!inc) return 0;
    const rawTs = inc.createdAt || inc.created_at;
    if (rawTs) {
        const parsed = Date.parse(rawTs);
        if (!Number.isNaN(parsed)) return parsed;
    }
    const idMatch = String(inc.id || '').match(/^inc_(\d{10,})/);
    if (idMatch) return Number(idMatch[1]);
    if (inc.date) {
        const dParsed = Date.parse(inc.date);
        if (!Number.isNaN(dParsed)) return dParsed;
    }
    return 0;
}

/** Returns a copy of incidents sorted newest-first. */
function sortIncidentsNewestFirst(list) {
    return [...(list || [])].sort((a, b) => getIncidentTimestampMs(b) - getIncidentTimestampMs(a));
}

/** Normalizes class/section strings (e.g. "Form 3-B", "3A", "L6A") into base Form labels ("Form 3", "Lower 6"). */
function normalizeBaseForm(rawForm) {
    const s = String(rawForm || '').trim();
    if (!s) return 'General';
    const formMatch = s.match(/form\s*(\d+)/i) || s.match(/^(\d+)[a-zA-Z-]*$/);
    if (formMatch) return `Form ${formMatch[1]}`;
    if (/^(lower\s*6|l6)/i.test(s)) return 'Lower 6';
    if (/^(upper\s*6|u6)/i.test(s)) return 'Upper 6';
    const stdMatch = s.match(/(?:standard|std)\s*(\d+)/i);
    if (stdMatch) return `Standard ${stdMatch[1]}`;
    return s;
}

/** Excludes synthetic QA/test students and incidents from analytics & cluster alerts. */
function isExcludedTestRecord(rec) {
    if (!rec) return true;
    const id = String(rec.id || '').toLowerCase();
    const stuId = String(rec.studentId || rec.student_id || rec.studentNumber || '').toLowerCase();
    const name = String(rec.studentName || rec.student_name || rec.name || '').trim().toLowerCase();
    const desc = String(rec.description || '').toLowerCase();
    return id.startsWith('inc_test_') || id === 'stu_test_01' || id === 'stu_1794342607079' ||
        stuId === 'stu_test_01' || stuId === 'stu_1794342607079' || stuId === 'stu-test-2026' ||
        name === 'test student' || name === 'automated test student' || name === 'test' || name === 'rarar' ||
        desc.includes('auditor bot');
}

/** Refreshes incidents directly from Supabase ordered newest-first. */
async function refreshIncidentsFromSupabase() {
    if (!supabase) return;
    try {
        const { data, error } = await supabase.from('incidents').select('*').order('created_at', { ascending: false });
        if (!error && Array.isArray(data)) {
            db.incidents = sortIncidentsNewestFirst(data.map(mapIncidentRow));
            saveDb();
        }
    } catch (err) {
        console.warn('[Supabase Live Incidents Pull Notice]:', err.message);
    }
}

/** Refreshes students directly from Supabase ordered alphabetically. */
async function refreshStudentsFromSupabase() {
    if (!supabase) return;
    try {
        const { data, error } = await supabase.from('students').select('*').order('name');
        if (!error && Array.isArray(data)) {
            db.students = data.map(mapStudentRow);
            saveDb();
        }
    } catch (err) {
        console.warn('[Supabase Live Students Pull Notice]:', err.message);
    }
}
const mapInterventionRow = (iv) => ({
    id: iv.id, studentId: iv.student_id, studentName: iv.student_name, schoolId: iv.school_id, school: iv.school,
    type: iv.type, counselorName: iv.counselor_name, riskScoreAtEntry: parseInt(iv.risk_score_at_entry || 0, 10),
    targetRiskScore: parseInt(iv.target_risk_score || 0, 10), outcome: iv.outcome || 'In Progress',
    notes: iv.notes || '', followUpDate: iv.follow_up_date || '', createdAt: iv.created_at
});
const mapAttendanceRow = (a) => ({
    id: a.id, studentId: a.student_id, studentNumber: a.student_number, studentName: a.student_name,
    form: a.form, classId: a.class_id, schoolId: a.school_id, date: a.date, status: a.status,
    period: a.period || 'Full Day', remarks: a.remarks || ''
});

/** Attaches resolved school name and district metadata to an incident or student record. */
function enrichWithSchool(record) {
    const sch = (db.schools || []).find(s => s.id === record.schoolId);
    return {
        ...record,
        school: record.school || (sch ? sch.name : 'Port of Spain North Secondary'),
        district: record.district || (sch ? sch.district : 'St. George East District')
    };
}

/** Pulls and hydrates all core collections and paginated attendance logs from Supabase. */
async function refreshFromSupabase() {
    if (!supabase) return;
    try {
        const [
            { data: schools, error: errSch },
            { data: classes, error: errCls },
            { data: users, error: errUsr },
            { data: students, error: errStu },
            { data: incidents, error: errInc },
            { data: interventions, error: errInt }
        ] = await Promise.all([
            supabase.from('schools').select('*'),
            supabase.from('classes').select('*'),
            supabase.from('users').select('*'),
            supabase.from('students').select('*'),
            supabase.from('incidents').select('*').order('created_at', { ascending: false }),
            supabase.from('interventions').select('*')
        ]);

        if (!errSch && schools) db.schools = schools.map(mapSchoolRow);
        if (!errCls && classes) db.classes = classes.map(mapClassRow);
        if (!errUsr && users) db.users = users.map(mapUserRow);
        if (!errStu && students) db.students = students.map(mapStudentRow);
        if (!errInc && incidents) db.incidents = sortIncidentsNewestFirst(incidents.map(mapIncidentRow));
        if (!errInt && Array.isArray(interventions)) db.interventions = interventions.map(mapInterventionRow);

        // Paginate attendance_logs since row counts can exceed Supabase's 1000-row single-query limit
        try {
            const pulledLogs = [];
            let offset = 0;
            const pageSize = 1000;
            while (true) {
                const { data: attRows, error: errAtt } = await supabase
                    .from('attendance_logs')
                    .select('*')
                    .order('date', { ascending: true })
                    .range(offset, offset + pageSize - 1);
                if (errAtt || !Array.isArray(attRows) || attRows.length === 0) break;
                attRows.forEach(a => pulledLogs.push(mapAttendanceRow(a)));
                if (attRows.length < pageSize) break;
                offset += pageSize;
            }
            if (pulledLogs.length > 0) db.attendanceLogs = pulledLogs;
        } catch (attPullErr) {
            console.warn('[Supabase Attendance Pull] Notice:', attPullErr.message);
        }

        saveDb();
        console.log(`[Supabase Live Pull] Hydrated ${db.schools.length} schools, ${db.classes.length} classes, ${db.users.length} users, ${db.students.length} students, ${db.incidents.length} incidents, ${(db.interventions || []).length} interventions, ${(db.attendanceLogs || []).length} attendance logs.`);
    } catch (err) {
        console.warn('[Supabase Live Pull] Notice:', err.message);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2b. Push-Based Real-Time Sync (SSE + Supabase postgres_changes, Zero Polling)
// ─────────────────────────────────────────────────────────────────────────────
const sseClients = new Set();
function broadcastSseEvent(type, detail) {
    const payload = JSON.stringify({ type: type || 'all', ts: Date.now(), detail: detail || null });
    for (const client of sseClients) {
        try {
            client.write(`event: sync\ndata: ${payload}\n\n`);
        } catch (_) {
            sseClients.delete(client);
        }
    }
}

let realtimePullTimer = null;
function scheduleRealtimePull(tableName, eventType) {
    if (realtimePullTimer) clearTimeout(realtimePullTimer);
    realtimePullTimer = setTimeout(async () => {
        realtimePullTimer = null;
        await refreshFromSupabase();
        broadcastSseEvent(tableName || 'all', { eventType: eventType || 'UPDATE', source: 'supabase_realtime' });
    }, 300);
}

// Initial pull on server boot + event-driven Supabase Realtime push listener
refreshFromSupabase();
if (supabase && typeof supabase.channel === 'function') {
    const watchedTables = ['students', 'incidents', 'classes', 'pbis_rewards', 'student_concerns', 'attendance_logs', 'interventions'];
    watchedTables.forEach(tbl => {
        const ch = supabase.channel(`sentinel-server-${tbl}`);
        ch.on('postgres_changes', { event: '*', schema: 'public', table: tbl }, (payload) => {
            console.log(`[Supabase Realtime] Push signal: ${tbl} (${payload.eventType})`);
            scheduleRealtimePull(tbl, payload.eventType);
        }).subscribe((status) => {
            if (status === 'SUBSCRIBED') {
                console.log(`[Supabase Realtime] Server subscribed: ${tbl}`);
            }
        });
    });
}

// Ensure all expected collections exist (backwards-compat guard)
['schools', 'classes', 'students', 'users', 'incidents', 'interventions'].forEach(col => {
    if (!Array.isArray(db[col])) db[col] = [];
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Express Setup & Legacy Route Redirects
// ─────────────────────────────────────────────────────────────────────────────
const app  = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
});

// Preserve legacy stub URLs with 302 redirects instead of standalone HTML files
const LEGACY_PAGE_REDIRECTS = {
    '/dean.html': '/dean-dashboard.html',
    '/analytics.html': '/dashboard.html#incident-records',
    '/ministry.html': '/dashboard.html',
    '/triage.html': '/dashboard.html',
    '/overview.html': '/dashboard.html'
};
Object.entries(LEGACY_PAGE_REDIRECTS).forEach(([fromPath, toPath]) => {
    app.get(fromPath, (req, res) => res.redirect(302, toPath));
});

app.use(express.static(path.join(__dirname)));

// ─────────────────────────────────────────────────────────────────────────────
// 4. Health Check
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
    res.json({
        status:        'online',
        database:      'supabase',
        supabaseUrl:   SUPABASE_URL,
        userCount:     db.users.length,
        incidentCount: db.incidents.length,
        schoolCount:   db.schools.length,
        studentCount:  db.students.length
    });
});

// Server-Sent Events (SSE) push stream for real-time cross-browser updates
app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    sseClients.add(res);
    const keepAlive = setInterval(() => {
        try { res.write(': keepalive\n\n'); } catch (_) { clearInterval(keepAlive); sseClients.delete(res); }
    }, 25000);
    req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4b. DECISION ENGINE & SEVERITY WEIGHTING MATRIX ROUTES (W_level)
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/engine/matrix-config', (req, res) => {
    res.json({
        success: true,
        matrix: SEVERITY_WEIGHT_MATRIX,
        thresholds: TRIAGE_THRESHOLDS
    });
});

app.post('/api/engine/evaluate', (req, res) => {
    try {
        const { incidents, studentId } = req.body;
        let incList = [];

        if (Array.isArray(incidents)) {
            incList = incidents;
        } else if (studentId) {
            const cleanId = String(studentId).toLowerCase().trim();
            incList = db.incidents.filter(i =>
                (i.studentId && i.studentId.toLowerCase() === cleanId) ||
                (i.studentName && i.studentName.toLowerCase().includes(cleanId))
            );
        }

        const evaluation = evaluateDecisionFactor(incList);
        res.json({
            success: true,
            evaluation
        });
    } catch (err) {
        res.status(500).json({ error: 'Evaluation failed: ' + err.message });
    }
});

app.get('/api/engine/students-evaluation', (req, res) => {
    try {
        const evaluations = db.students.map(st => {
            const sName = (st.name || '').toLowerCase();
            const sId = (st.studentNumber || st.id || '').toLowerCase();
            const studentIncs = db.incidents.filter(i => {
                const incStuId = (i.studentId || '').toLowerCase();
                const incStudent = (i.studentName || i.student || '').toLowerCase();
                return (incStuId && (incStuId === sId || incStuId === st.id.toLowerCase())) ||
                       (incStudent && sName && (incStudent.includes(sName) || sName.includes(incStudent)));
            });

            const evalResult = evaluateDecisionFactor(studentIncs);
            return {
                studentId: st.id,
                studentNumber: st.studentNumber || st.id,
                name: st.name,
                form: st.form,
                school: st.school || 'Port of Spain North Secondary',
                schoolId: st.schoolId,
                district: st.district || 'St. George East District',
                status: st.status || 'Active',
                currentTriageLevel: st.triageLevel || 0,
                attendance: (st.attendance !== undefined && st.attendance !== null) ? Number(st.attendance) : 95,
                incidentCount: studentIncs.length,
                evaluation: evalResult
            };
        });

        // Sort descending by decision factor risk score
        evaluations.sort((a, b) => b.evaluation.score - a.evaluation.score);

        res.json({
            success: true,
            totalStudents: evaluations.length,
            evaluations
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to evaluate students: ' + err.message });
    }
});


// ─────────────────────────────────────────────────────────────────────────────
// 5. Modular Feature Routes (Auth, Incidents, Students, Academics, Analytics)
// ─────────────────────────────────────────────────────────────────────────────
const routeContext = {
    db,
    supabase,
    saveDb,
    broadcastSseEvent,
    enrichWithSchool,
    normalizeIncidentStatus,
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
    mapInterventionRow,
    SEVERITY_WEIGHT_MATRIX,
    TRIAGE_THRESHOLDS,
    evaluateDecisionFactor
};

registerAuthRoutes(app, routeContext);
registerIncidentRoutes(app, routeContext);
registerStudentRoutes(app, routeContext);
registerAcademicRoutes(app, routeContext);
registerAnalyticsRoutes(app, routeContext);
// ─────────────────────────────────────────────────────────────────────────────
// 12. Fallback – serve index.html for the root (SPA support)
// ─────────────────────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 13. Start Server
// ─────────────────────────────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
    console.log('=======================================================');
    console.log(` Sentinel Edu Server is LIVE on port ${PORT}`);
    console.log(` Open:     http://localhost:${PORT}`);
    console.log(` Database: Supabase (wrumedevccqkopguaxdi.supabase.co)`);
    console.log(` Schools:  ${db.schools.length}  |  Users: ${db.users.length}  |  Incidents: ${db.incidents.length}`);
    console.log('=======================================================');
});
