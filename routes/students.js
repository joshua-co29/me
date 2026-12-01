// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Student & Attendance Routes (routes/students.js)
// Manages student profiles, school/class rosters, and bulk attendance logs.
// ─────────────────────────────────────────────────────────────────────────────

/** Registers /api/students* and /api/attendance* endpoints onto the Express app. */
function registerStudentRoutes(app, ctx) {
    const {
        db,
        supabase,
        saveDb,
        broadcastSseEvent,
        enrichWithSchool,
        refreshStudentsFromSupabase
    } = ctx;

    // ── Student Profile Routes ───────────────────────────────────────────────

    // GET all students (Ministry overview)
    app.get('/api/students', async (req, res) => {
        await refreshStudentsFromSupabase();

        const enriched = (db.students || []).map(stu => ({
            ...enrichWithSchool(stu),
            gpa: stu.gpa !== undefined && stu.gpa !== null ? Number(stu.gpa) : null,
            courseFailures: stu.courseFailures !== undefined && stu.courseFailures !== null ? parseInt(stu.courseFailures, 10) : null,
            studentId: stu.studentId || stu.id
        }));
        res.json(enriched);
    });

    // GET all students in a class (live refresh from Supabase)
    app.get('/api/students/by-class/:classId', async (req, res) => {
        await refreshStudentsFromSupabase();
        const { classId } = req.params;
        const students = db.students.filter(s => s.classId === classId).map(enrichWithSchool);
        res.json(students);
    });

    // GET all students in a school (live refresh from Supabase, matching schoolId or school name)
    app.get('/api/students/by-school/:schoolId', async (req, res) => {
        await refreshStudentsFromSupabase();
        const { schoolId } = req.params;
        const schObj = (db.schools || []).find(s => s.id === schoolId);
        const schNameLow = schObj ? (schObj.name || '').toLowerCase() : '';
        const students = db.students.filter(s =>
            s.schoolId === schoolId ||
            (schNameLow && (s.school || '').toLowerCase() === schNameLow)
        ).map(enrichWithSchool);
        res.json(students);
    });

    // CREATE or RESTORE a student file (POST /api/students)
    app.post('/api/students', async (req, res) => {
        try {
            const student = req.body;
            if (!student || !student.name) {
                return res.status(400).json({ error: 'Student name is required' });
            }
            const matchedSch = !student.schoolId && student.school
                ? (db.schools || []).find(s => (s.name || '').toLowerCase() === String(student.school).trim().toLowerCase())
                : null;
            const newStu = enrichWithSchool({
                id: student.id || ('stu_' + Date.now()),
                studentNumber: student.studentNumber || student.studentId || null,
                name: student.name,
                firstName: student.firstName || student.name.split(' ')[0],
                lastName: student.lastName || student.name.split(' ').slice(1).join(' '),
                classId: student.classId || null,
                schoolId: student.schoolId || (matchedSch ? matchedSch.id : 'sch_001'),
                school: student.school || (matchedSch ? matchedSch.name : ''),
                district: student.district || (matchedSch ? matchedSch.district : ''),
                form: student.form || 'General',
                incidentCount: student.incidentCount || 0,
                triageLevel: student.triageLevel !== undefined ? student.triageLevel : 0,
                attendance: student.attendance !== undefined ? parseInt(student.attendance, 10) : 95,
                gpa: student.gpa !== undefined ? Number(parseFloat(student.gpa).toFixed(2)) : 3.00,
                courseFailures: student.courseFailures !== undefined ? parseInt(student.courseFailures, 10) : 0,
                status: student.status || 'Active',
                createdAt: student.createdAt || new Date().toISOString()
            });

            const existingIdx = db.students.findIndex(s => s.id === newStu.id);
            if (existingIdx !== -1) {
                db.students[existingIdx] = newStu;
            } else {
                db.students.unshift(newStu);
            }
            saveDb();

            if (supabase) {
                try {
                    await supabase.from('students').upsert({
                        id: newStu.id,
                        student_number: newStu.studentNumber,
                        name: newStu.name,
                        first_name: newStu.firstName,
                        last_name: newStu.lastName,
                        class_id: newStu.classId,
                        school_id: newStu.schoolId,
                        form: newStu.form,
                        incident_count: newStu.incidentCount,
                        triage_level: newStu.triageLevel,
                        attendance: newStu.attendance,
                        status: newStu.status
                    });
                } catch (sErr) {
                    console.warn('[Supabase Student Restore/Create] Notice:', sErr.message);
                }
            }

            broadcastSseEvent('students', { id: newStu.id, action: 'INSERT' });
            res.status(201).json({ success: true, student: newStu });
        } catch (err) {
            console.error('Create student error:', err);
            res.status(500).json({ error: 'Failed to create/restore student: ' + err.message });
        }
    });

    // UPDATE a student file (PUT /api/students/:id)
    app.put('/api/students/:id', async (req, res) => {
        try {
            const { id } = req.params;
            const updates = req.body;
            const idx = db.students.findIndex(s => s.id === id || s.studentId === id);
            if (idx === -1) {
                return res.status(404).json({ error: 'Student file not found' });
            }

            const student = db.students[idx];
            if (updates.name !== undefined) student.name = updates.name;
            if (updates.form !== undefined) student.form = updates.form;
            if (updates.school !== undefined) student.school = updates.school;
            if (updates.schoolId !== undefined) student.schoolId = updates.schoolId;
            if (updates.classId !== undefined) student.classId = updates.classId;
            if (updates.district !== undefined) student.district = updates.district;
            if (updates.triageLevel !== undefined) student.triageLevel = parseInt(updates.triageLevel);
            if (updates.incidentCount !== undefined) student.incidentCount = parseInt(updates.incidentCount);
            if (updates.attendance !== undefined) student.attendance = parseInt(updates.attendance);
            if (updates.gpa !== undefined) student.gpa = Number(Math.max(0, Math.min(4.0, parseFloat(updates.gpa))).toFixed(2));
            if (updates.courseFailures !== undefined) student.courseFailures = Math.max(0, parseInt(updates.courseFailures) || 0);
            if (updates.lastReview !== undefined) student.lastReview = updates.lastReview;
            student.updatedAt = new Date().toISOString();

            saveDb();

            if (supabase) {
                try {
                    let { error: sErr } = await supabase.from('students').update({
                        name: student.name,
                        form: student.form,
                        class_id: student.classId,
                        school_id: student.schoolId,
                        school: student.school,
                        district: student.district,
                        triage_level: student.triageLevel,
                        incident_count: student.incidentCount,
                        attendance: student.attendance,
                        gpa: student.gpa,
                        course_failures: student.courseFailures
                    }).eq('id', student.id);
                    if (sErr) {
                        const fallback = await supabase.from('students').update({
                            name: student.name,
                            form: student.form,
                            class_id: student.classId,
                            triage_level: student.triageLevel,
                            incident_count: student.incidentCount,
                            attendance: student.attendance
                        }).eq('id', student.id);
                        sErr = fallback.error;
                    }
                    if (sErr) console.warn('[Supabase Student Update] Sync notice:', sErr.message);
                    else console.log(`[Supabase Student Update] Updated ${student.name} in online database ✓`);
                } catch (sErr) {
                    console.warn('[Supabase Student Update] Sync notice:', sErr.message);
                }
            }

            console.log(`[Student] Updated file for ${student.name} (${student.id})`);
            broadcastSseEvent('students', { id: student.id, action: 'UPDATE' });
            res.json({ success: true, student });
        } catch (err) {
            console.error('Update student error:', err);
            res.status(500).json({ error: 'Failed to update student: ' + err.message });
        }
    });

    // DELETE a student file (DELETE /api/students/:id)
    app.delete('/api/students/:id', async (req, res) => {
        try {
            const { id } = req.params;
            const idx = db.students.findIndex(s => s.id === id || s.studentId === id);
            if (idx === -1) {
                return res.status(404).json({ error: 'Student file not found' });
            }

            const removed = db.students.splice(idx, 1)[0];
            saveDb();

            if (supabase) {
                try {
                    const { error: sErr } = await supabase.from('students')
                        .delete()
                        .eq('id', removed.id);
                    if (sErr) console.warn('[Supabase Student Delete] Notice:', sErr.message);
                    else console.log(`[Supabase Student Delete] Deleted ${removed.name} from online database ✓`);
                } catch (sErr) {
                    console.warn('[Supabase Student Delete] Notice:', sErr.message);
                }
            }

            console.log(`[Student] Deleted student file ${removed.name} (${removed.id})`);
            res.json({ success: true, message: 'Student file deleted', student: removed });
        } catch (err) {
            console.error('Delete student error:', err);
            res.status(500).json({ error: 'Failed to delete student: ' + err.message });
        }
    });

    // ── Attendance Routes ────────────────────────────────────────────────────

    // GET attendance logs with optional filter by ?studentId=... and ?form=...
    app.get('/api/attendance', (req, res) => {
        let logs = db.attendanceLogs || [];
        if (req.query.studentId) {
            const sid = req.query.studentId.toLowerCase();
            logs = logs.filter(l => (l.studentId && l.studentId.toLowerCase() === sid) || (l.studentNumber && l.studentNumber.toLowerCase() === sid));
        }
        if (req.query.form) {
            const f = req.query.form.toLowerCase();
            logs = logs.filter(l => (l.form && l.form.toLowerCase() === f));
        }
        res.json(logs);
    });

    // GET attendance summary and rate for a specific student
    app.get('/api/attendance/:studentId', (req, res) => {
        const sid = req.params.studentId.toLowerCase();
        const logs = (db.attendanceLogs || []).filter(l =>
            (l.studentId && l.studentId.toLowerCase() === sid) ||
            (l.studentNumber && l.studentNumber.toLowerCase() === sid)
        );
        const student = (db.students || []).find(s =>
            (s.id && s.id.toLowerCase() === sid) ||
            (s.studentNumber && s.studentNumber.toLowerCase() === sid)
        );
        let totalDays = 0;
        let presentCount = 0;
        let lateCount = 0;
        let absentCount = 0;
        let excusedCount = 0;
        logs.forEach(l => {
            if (l.status === 'Monthly Summary' && /^\d+\/\d+$/.test(l.period || '')) {
                const [pStr, tStr] = l.period.split('/');
                const p = parseInt(pStr, 10) || 0;
                const t = parseInt(tStr, 10) || 0;
                presentCount += p;
                totalDays += t;
                absentCount += Math.max(0, t - p);
            } else {
                totalDays++;
                if (l.status === 'Present') presentCount++;
                else if (l.status === 'Late') lateCount++;
                else if (l.status === 'Absent') absentCount++;
                else if (l.status === 'Excused') excusedCount++;
            }
        });
        const rate = totalDays > 0 ? Math.round(((presentCount + lateCount) / totalDays) * 100) : (student?.attendance || 95);

        res.json({
            studentId: req.params.studentId,
            studentName: student?.name || logs[0]?.studentName || 'Unknown',
            form: student?.form || logs[0]?.form || 'Unknown',
            attendanceRate: rate,
            totalDays,
            presentCount,
            lateCount,
            absentCount,
            excusedCount,
            logs
        });
    });

    // POST bulk attendance logs for a student (synced to Supabase attendance_logs)
    app.post('/api/attendance/bulk', async (req, res) => {
        try {
            const { studentId, logs, replaceExisting } = req.body || {};
            if (!Array.isArray(logs)) {
                return res.status(400).json({ error: 'logs array is required' });
            }
            if (!Array.isArray(db.attendanceLogs)) db.attendanceLogs = [];
            if (replaceExisting && studentId) {
                const sidLower = String(studentId).toLowerCase();
                db.attendanceLogs = db.attendanceLogs.filter(l =>
                    !(l.studentId && l.studentId.toLowerCase() === sidLower) &&
                    !(l.studentNumber && l.studentNumber.toLowerCase() === sidLower)
                );
            }
            const existingIds = new Set(db.attendanceLogs.map(l => l.id));
            logs.forEach(entry => {
                if (!entry || !entry.id || existingIds.has(entry.id)) return;
                existingIds.add(entry.id);
                db.attendanceLogs.push(entry);
            });

            if (supabase) {
                try {
                    if (replaceExisting && studentId) {
                        await supabase.from('attendance_logs').delete().eq('student_id', studentId);
                    }
                    const rows = logs.map(l => ({
                        id: l.id,
                        student_id: l.studentId,
                        student_number: l.studentNumber || null,
                        student_name: l.studentName || null,
                        form: l.form || null,
                        class_id: l.classId || null,
                        school_id: l.schoolId || null,
                        date: l.date,
                        status: l.status || 'Present',
                        period: l.period || 'Full Day',
                        remarks: l.remarks || ''
                    }));
                    for (let i = 0; i < rows.length; i += 500) {
                        await supabase.from('attendance_logs').upsert(rows.slice(i, i + 500), { onConflict: 'id,date' });
                    }
                } catch (supaErr) {
                    console.warn('[Supabase Attendance Bulk] Notice:', supaErr.message);
                }
            }

            broadcastSseEvent('attendance_logs', { count: logs.length, action: 'UPSERT' });
            res.status(201).json({ success: true, count: logs.length });
        } catch (err) {
            res.status(500).json({ error: 'Failed to save attendance logs: ' + err.message });
        }
    });
}

module.exports = { registerStudentRoutes };
