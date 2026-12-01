// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Schools, Classes, Staff & Interventions Routes
// (routes/academics.js)
// ─────────────────────────────────────────────────────────────────────────────
const bcrypt = require('bcryptjs');

/** Registers /api/schools, /api/classes, /api/staff, /api/teachers, and /api/interventions endpoints. */
function registerAcademicRoutes(app, ctx) {
    const {
        db,
        supabase,
        saveDb,
        evaluateDecisionFactor,
        mapInterventionRow
    } = ctx;

    // ── School Routes ────────────────────────────────────────────────────────

    // GET all schools
    app.get('/api/schools', (req, res) => {
        res.json(db.schools);
    });

    // GET one school with classes and teachers populated
    app.get('/api/schools/:schoolId', (req, res) => {
        const { schoolId } = req.params;
        const school = db.schools.find(s => s.id === schoolId);

        if (!school) {
            return res.status(404).json({ error: 'School not found.' });
        }

        // Populate classes for this school
        const classes = db.classes
            .filter(c => c.schoolId === schoolId)
            .map(c => {
                const teacher = db.users.find(u => u.id === c.teacherId);
                return {
                    ...c,
                    teacher: teacher
                        ? { id: teacher.id, name: teacher.name, email: teacher.email, subjects: teacher.subjects || [] }
                        : null
                };
            });

        // Populate teachers (all users assigned to this school)
        const staff = db.users
            .filter(u => u.schoolId === schoolId)
            .map(({ passwordHash, ...safe }) => safe);  // omit password hash

        res.json({ ...school, classes, staff });
    });

    // ── Class Routes ─────────────────────────────────────────────────────────

    // GET all classes (with teacher info)
    app.get('/api/classes', (req, res) => {
        const classes = (db.classes || []).map(c => {
            const teacher = (db.users || []).find(u => u.id === c.teacherId);
            return {
                ...c,
                teacherName: teacher ? teacher.name : 'Unassigned Teacher',
                teacher: teacher
                    ? { id: teacher.id, name: teacher.name, email: teacher.email, subjects: teacher.subjects || [] }
                    : null
            };
        });
        res.json(classes);
    });

    // GET all classes for a school (with teacher info)
    app.get('/api/classes/by-school/:schoolId', (req, res) => {
        const { schoolId } = req.params;
        const classes = db.classes
            .filter(c => c.schoolId === schoolId)
            .map(c => {
                const teacher = db.users.find(u => u.id === c.teacherId);
                return {
                    ...c,
                    teacher: teacher
                        ? { id: teacher.id, name: teacher.name, email: teacher.email, subjects: teacher.subjects || [] }
                        : null
                };
            });
        res.json(classes);
    });

    // GET all classes assigned to a teacher (via assignedClassIds)
    app.get('/api/classes/by-teacher/:teacherId', (req, res) => {
        const { teacherId } = req.params;
        const teacher = db.users.find(u => u.id === teacherId);

        if (!teacher) {
            return res.status(404).json({ error: 'Teacher not found.' });
        }

        const assignedIds = teacher.assignedClassIds || [];
        const classes = db.classes.filter(c => assignedIds.includes(c.id));
        res.json(classes);
    });

    // ── Staff & Teacher Directory Routes ─────────────────────────────────────

    // GET all staff (Teachers, Deans, Counselors, Principals) for a school
    app.get('/api/staff/by-school/:schoolId', (req, res) => {
        const { schoolId } = req.params;
        const staffRoles = ['Teacher', 'Dean of Discipline', 'Guidance Counselor', 'Principal'];

        const staff = db.users
            .filter(u => u.schoolId === schoolId && staffRoles.includes(u.role))
            .map(({ passwordHash, ...safe }) => safe);  // omit password hash

        res.json(staff);
    });

    // GET all teachers & school faculty (Teachers, Deans, Principals, Counselors)
    app.get('/api/teachers', (req, res) => {
        const facultyRoles = ['teacher', 'dean', 'principal', 'counselor', 'guidance'];
        const teachers = (db.users || [])
            .filter(u => {
                const r = (u.role || '').toLowerCase();
                return facultyRoles.some(role => r.includes(role)) || !r.includes('ministry');
            })
            .map(({ passwordHash, ...safe }) => {
                const sch = (db.schools || []).find(s => s.id === safe.schoolId);
                return {
                    ...safe,
                    schoolName: sch ? sch.name : 'Unassigned',
                    district: sch ? sch.district : 'Unassigned'
                };
            });
        res.json(teachers);
    });

    // POST – Create a new teacher / faculty account (login-ready with password hash)
    app.post('/api/teachers', async (req, res) => {
        try {
            const { name, email, password, role, schoolId, subjects, assignedClassIds } = req.body;

            if (!name || !email) {
                return res.status(400).json({ error: 'Full name and email are required to create a staff account.' });
            }

            const cleanEmail = email.toLowerCase().trim();
            const existing = db.users.find(u => u.email.toLowerCase() === cleanEmail);
            if (existing) {
                return res.status(409).json({ error: `An account with email "${cleanEmail}" already exists.` });
            }

            const plainPass = (password && password.trim().length >= 6) ? password.trim() : 'demo1234';
            const passwordHash = await bcrypt.hash(plainPass, 10);

            const newTeacher = {
                id: 'usr_' + (role || 'teacher').toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Date.now(),
                name: name.trim(),
                email: cleanEmail,
                role: role || 'Teacher',
                schoolId: schoolId || null,
                assignedClassIds: Array.isArray(assignedClassIds) ? assignedClassIds : [],
                coversForms: [],
                deanCoverage: null,
                subjects: Array.isArray(subjects) ? subjects : (subjects ? [subjects] : ['General Studies']),
                passwordHash,
                createdAt: new Date().toISOString()
            };

            db.users.push(newTeacher);
            saveDb();

            // Sync to Supabase online database
            if (supabase) {
                try {
                    await supabase.from('users').upsert({
                        id: newTeacher.id,
                        name: newTeacher.name,
                        email: newTeacher.email,
                        role: newTeacher.role,
                        school_id: newTeacher.schoolId,
                        subjects: newTeacher.subjects,
                        assigned_class_ids: newTeacher.assignedClassIds,
                        password_hash: passwordHash,
                        created_at: newTeacher.createdAt
                    });
                    console.log(`[Supabase Sync] Staff account created for ${newTeacher.name} (${newTeacher.role}) ✓`);
                } catch (err) {
                    console.warn('[Supabase Sync] Teacher create warning:', err.message);
                }
            }

            const sch = (db.schools || []).find(s => s.id === newTeacher.schoolId);
            const { passwordHash: _, ...safeTeacher } = newTeacher;
            safeTeacher.schoolName = sch ? sch.name : 'Unassigned';

            res.status(201).json({
                success: true,
                teacher: safeTeacher,
                message: `Account created successfully for ${newTeacher.name} (${newTeacher.role}). They can now sign in using ${newTeacher.email} and password.`
            });
        } catch (err) {
            console.error('Create teacher error:', err);
            res.status(500).json({ error: 'Failed to create staff account: ' + err.message });
        }
    });

    // PUT – Update an existing staff member (reassign school, update role, subjects, etc.)
    app.put('/api/teachers/:id', async (req, res) => {
        try {
            const { id } = req.params;
            const updates = req.body;

            const teacher = db.users.find(u => u.id === id);
            if (!teacher) {
                return res.status(404).json({ error: 'Staff member not found.' });
            }

            if (updates.name !== undefined) teacher.name = updates.name.trim();
            if (updates.email !== undefined) teacher.email = updates.email.toLowerCase().trim();
            if (updates.role !== undefined) teacher.role = updates.role.trim();
            if (updates.schoolId !== undefined) teacher.schoolId = updates.schoolId || null;
            if (updates.subjects !== undefined) teacher.subjects = Array.isArray(updates.subjects) ? updates.subjects : [updates.subjects];
            if (updates.assignedClassIds !== undefined) teacher.assignedClassIds = updates.assignedClassIds;

            saveDb();

            if (supabase) {
                try {
                    await supabase.from('users').update({
                        name: teacher.name,
                        email: teacher.email,
                        role: teacher.role,
                        school_id: teacher.schoolId,
                        subjects: teacher.subjects,
                        assigned_class_ids: teacher.assignedClassIds
                    }).eq('id', teacher.id);
                } catch (err) {
                    console.warn('[Supabase Sync] Teacher update warning:', err.message);
                }
            }

            const sch = (db.schools || []).find(s => s.id === teacher.schoolId);
            const { passwordHash: _, ...safeTeacher } = teacher;
            safeTeacher.schoolName = sch ? sch.name : 'Unassigned';

            res.json({ success: true, teacher: safeTeacher });
        } catch (err) {
            console.error('Update teacher error:', err);
            res.status(500).json({ error: 'Failed to update teacher: ' + err.message });
        }
    });

    // POST – Assign an existing teacher to a school
    app.post('/api/schools/:schoolId/teachers', async (req, res) => {
        try {
            const { schoolId } = req.params;
            const { teacherId } = req.body;

            if (!teacherId) {
                return res.status(400).json({ error: 'teacherId is required.' });
            }

            const school = db.schools.find(s => s.id === schoolId);
            if (!school) {
                return res.status(404).json({ error: 'School not found.' });
            }

            const teacher = db.users.find(u => u.id === teacherId);
            if (!teacher) {
                return res.status(404).json({ error: 'Teacher not found.' });
            }

            teacher.schoolId = schoolId;
            saveDb();

            if (supabase) {
                try {
                    await supabase.from('users').update({ school_id: schoolId }).eq('id', teacherId);
                } catch (err) {
                    console.warn('[Supabase Sync] Assign teacher warning:', err.message);
                }
            }

            const { passwordHash: _, ...safeTeacher } = teacher;
            safeTeacher.schoolName = school.name;

            res.json({
                success: true,
                message: `Successfully assigned ${teacher.name} to ${school.name}.`,
                teacher: safeTeacher
            });
        } catch (err) {
            res.status(500).json({ error: 'Failed to assign teacher: ' + err.message });
        }
    });

    // DELETE – Remove/Unassign a teacher from a school
    app.delete('/api/schools/:schoolId/teachers/:teacherId', async (req, res) => {
        try {
            const { schoolId, teacherId } = req.params;

            const teacher = db.users.find(u => u.id === teacherId);
            if (!teacher) {
                return res.status(404).json({ error: 'Teacher not found.' });
            }

            teacher.schoolId = null;
            saveDb();

            if (supabase) {
                try {
                    await supabase.from('users').update({ school_id: null }).eq('id', teacherId);
                } catch (err) {
                    console.warn('[Supabase Sync] Unassign teacher warning:', err.message);
                }
            }

            res.json({
                success: true,
                message: `Successfully removed ${teacher.name} from school staff.`
            });
        } catch (err) {
            res.status(500).json({ error: 'Failed to unassign teacher: ' + err.message });
        }
    });

    // ── Clinical Interventions & SSSD Case Routes ────────────────────────────

    app.get('/api/interventions', async (req, res) => {
        if (supabase) {
            try {
                const { data, error } = await supabase.from('interventions').select('*').order('created_at', { ascending: false });
                if (!error && Array.isArray(data)) {
                    db.interventions = data.map(mapInterventionRow);
                    saveDb();
                }
            } catch (err) {
                console.warn('[Supabase Interventions Pull Notice]:', err.message);
            }
        }
        res.json(db.interventions || []);
    });

    app.post('/api/interventions', async (req, res) => {
        try {
            const body = req.body || {};
            if (!body.studentName || !body.type) {
                return res.status(400).json({ error: 'studentName and intervention type are required.' });
            }
            let entryRisk = parseInt(body.riskScoreAtEntry || 0, 10);
            if (!entryRisk) {
                const cleanStuName = String(body.studentName || '').toLowerCase().trim();
                const stuIncs = (db.incidents || []).filter(i =>
                    (body.studentId && i.studentId === body.studentId) ||
                    (cleanStuName && (i.studentName || '').toLowerCase().trim() === cleanStuName)
                );
                entryRisk = Math.round(evaluateDecisionFactor(stuIncs).score || 0);
            }
            const entry = {
                id: body.id || ('int_' + Date.now()),
                studentId: body.studentId || null,
                studentName: body.studentName,
                schoolId: body.schoolId || 'sch_001',
                school: body.school || '',
                type: body.type,
                counselorName: body.counselorName || 'Guidance Officer',
                riskScoreAtEntry: entryRisk,
                targetRiskScore: parseInt(body.targetRiskScore || 0, 10),
                outcome: body.outcome || 'In Progress',
                notes: body.notes || '',
                followUpDate: body.followUpDate || '',
                createdAt: body.createdAt || new Date().toISOString()
            };
            if (!Array.isArray(db.interventions)) db.interventions = [];
            db.interventions.unshift(entry);
            saveDb();

            if (supabase) {
                try {
                    await supabase.from('interventions').upsert({
                        id: entry.id,
                        student_id: entry.studentId || 'unknown',
                        student_name: entry.studentName,
                        school_id: entry.schoolId,
                        school: entry.school,
                        type: entry.type,
                        counselor_name: entry.counselorName,
                        risk_score_at_entry: entry.riskScoreAtEntry,
                        target_risk_score: entry.targetRiskScore,
                        outcome: entry.outcome,
                        notes: entry.notes,
                        follow_up_date: entry.followUpDate
                    });
                } catch (sErr) {
                    console.warn('[Supabase Intervention Insert] Notice:', sErr.message);
                }
            }
            res.status(201).json({ success: true, intervention: entry });
        } catch (err) {
            res.status(500).json({ error: 'Failed to log intervention: ' + err.message });
        }
    });

    app.put('/api/interventions/:id', async (req, res) => {
        try {
            const { id } = req.params;
            const updates = req.body || {};
            const idx = (db.interventions || []).findIndex(iv => iv.id === id);
            if (idx === -1) return res.status(404).json({ error: 'Intervention record not found' });

            const iv = db.interventions[idx];
            if (updates.outcome !== undefined) iv.outcome = updates.outcome;
            if (updates.notes !== undefined) iv.notes = updates.notes;
            if (updates.followUpDate !== undefined) iv.followUpDate = updates.followUpDate;
            if (updates.targetRiskScore !== undefined) iv.targetRiskScore = parseInt(updates.targetRiskScore || 0);
            saveDb();

            if (supabase) {
                try {
                    await supabase.from('interventions').update({
                        outcome: iv.outcome,
                        notes: iv.notes,
                        follow_up_date: iv.followUpDate,
                        target_risk_score: iv.targetRiskScore
                    }).eq('id', iv.id);
                } catch (sErr) {
                    console.warn('[Supabase Intervention Update] Notice:', sErr.message);
                }
            }
            res.json({ success: true, intervention: iv });
        } catch (err) {
            res.status(500).json({ error: 'Failed to update intervention: ' + err.message });
        }
    });
}

module.exports = { registerAcademicRoutes };
