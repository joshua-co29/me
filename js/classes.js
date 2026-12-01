// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Classes & Homeroom Assignments Controller (js/classes.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

let currentUser = null;
let myClasses = [];
let allStudents = [];
let allIncidents = [];
let activeClassId = null;

// Current editing student session state
let currentEditStudent = null;
let currentStudentDays = []; // array of { date, dayName, isPresent }

document.addEventListener('DOMContentLoaded', async () => {
    currentUser = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    if (!currentUser) {
        window.location.href = 'login.html';
        return;
    }

    const role = (currentUser.role || '').toLowerCase();
    if (!role.includes('teacher')) {
        if (typeof redirectByRole === 'function') redirectByRole(currentUser);
        else window.location.href = 'dashboard.html';
        return;
    }

    const schoolBanner = document.getElementById('bannerSchoolName');
    if (schoolBanner) {
        schoolBanner.textContent = `${currentUser.schoolName || 'Port of Spain North Secondary'} • Faculty Portal`;
    }

    await loadClassesData();

    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(loadClassesData, { intervalMs: 8000 });
    }
});

async function loadClassesData() {
    const teacherId = currentUser.id || 'usr_teacher_01';
    const schId = currentUser.schoolId || 'sch_001';
    const schName = currentUser.schoolName || '';

    // 1. Initial synchronous populate from seed data
    if (window.SENTINEL_SEED_DATA) {
        if (Array.isArray(window.SENTINEL_SEED_DATA.classes)) {
            myClasses = window.SENTINEL_SEED_DATA.classes.filter(c =>
                c.teacherId === teacherId ||
                (Array.isArray(currentUser.assignedClassIds) && currentUser.assignedClassIds.includes(c.id))
            );
        }

        // If seed has no specific classes for this teacher, synthesize from assignedClassIds or defaults
        if (myClasses.length === 0) {
            const fallbackLabels = Array.isArray(currentUser.assignedClassIds) && currentUser.assignedClassIds.length > 0
                ? currentUser.assignedClassIds
                : ['Form 1A', 'Form 2A (Sample Class)'];

            myClasses = fallbackLabels.map((lbl, idx) => ({
                id: `cls_${idx + 1}`,
                label: lbl,
                form: lbl.includes('Form') ? lbl.split(' ')[0] + ' ' + (lbl.split(' ')[1] || '1') : `Form ${lbl}`,
                schoolId: schId,
                teacherId: teacherId
            }));
        }

        if (Array.isArray(window.SENTINEL_SEED_DATA.students)) {
            allStudents = window.SENTINEL_SEED_DATA.students.filter(s =>
                (s.schoolId || s.school_id) === schId ||
                (schName && (s.school || '').toLowerCase().includes(schName.toLowerCase()))
            );
        }

        if (Array.isArray(window.SENTINEL_SEED_DATA.incidents)) {
            allIncidents = window.SENTINEL_SEED_DATA.incidents.filter(i =>
                (i.schoolId || i.school_id) === schId ||
                (schName && (i.school || '').toLowerCase().includes(schName.toLowerCase()))
            );
        }
    }

    // Sync live students & classes from Supabase + backend API
    try {
        const sRes = await fetch(`${SUPABASE_REST_URL}/students?select=*&order=name.asc`, {
            headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` }
        }).catch(() => null);
        if (sRes && sRes.ok) {
            const rawStu = await sRes.json();
            if (Array.isArray(rawStu) && rawStu.length > 0) {
                allStudents = rawStu.map(st => ({
                    id: st.id,
                    studentNumber: st.student_number || st.id,
                    studentId: st.student_number || st.id,
                    name: st.name,
                    firstName: st.first_name,
                    lastName: st.last_name,
                    classId: st.class_id,
                    schoolId: st.school_id,
                    school: st.school || 'Port of Spain North Secondary',
                    district: st.district || 'St. George East District',
                    form: st.form,
                    incidentCount: st.incident_count || 0,
                    triageLevel: st.triage_level || 0,
                    attendance: (st.attendance !== undefined && st.attendance !== null) ? Number(st.attendance) : 95,
                    status: st.status || 'Active'
                })).filter(s =>
                    (s.schoolId || s.school_id) === schId ||
                    (schName && (s.school || '').toLowerCase().includes(schName.toLowerCase()))
                );
            }
        }
    } catch (_) {}

    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        const [clsRes, stuRes] = await Promise.all([
            fetch(`${apiBase}/api/classes/by-teacher/${teacherId}`).catch(() => null),
            fetch(`${apiBase}/api/students/by-school/${schId}`).catch(() => null)
        ]);
        if (clsRes && clsRes.ok) {
            const data = await clsRes.json();
            if (Array.isArray(data) && data.length > 0) myClasses = data;
        }
        if (stuRes && stuRes.ok && allStudents.length === 0) {
            const data = await stuRes.json();
            if (Array.isArray(data) && data.length > 0) allStudents = data;
        }
    } catch (_) {}

    const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('classes_page', {
        c: myClasses.map(c => `${c.id}|${c.label}`),
        s: allStudents.map(s => `${s.id}|${s.classId}|${s.form}|${s.attendance}`),
        i: allIncidents.map(i => `${i.id}|${i.status}`)
    });
    if (!changed && activeClassId) return;

    renderClassesBoxes();

    if (activeClassId && myClasses.some(c => c.id === activeClassId)) {
        selectClass(activeClassId);
    } else if (myClasses.length > 0) {
        selectClass(myClasses[0].id);
    }
}

function renderClassesBoxes() {
    const grid = document.getElementById('classesGrid');
    const counter = document.getElementById('classesCounterText');
    if (!grid) return;

    if (counter) {
        counter.textContent = `${myClasses.length} Assigned Class${myClasses.length !== 1 ? 'es' : ''}`;
    }

    if (myClasses.length === 0) {
        grid.innerHTML = '<div style="color: #64748b; padding: 2rem;">No classes assigned to your profile.</div>';
        return;
    }

    grid.innerHTML = myClasses.map(cls => {
        const isSel = cls.id === activeClassId ? 'is-active' : '';
        const incCount = allIncidents.filter(i =>
            i.classId === cls.id ||
            (cls.form && i.form && i.form.toLowerCase().includes(cls.form.toLowerCase())) ||
            (cls.label && i.form && i.form.toLowerCase().includes(cls.label.toLowerCase()))
        ).length;

        return `
            <div class="class-box ${isSel}" id="box_${cls.id}" onclick="selectClass('${cls.id}')">
                <div>
                    <div class="class-box-title">${cls.label || cls.id}</div>
                    <div class="class-box-form">${cls.form || 'Form 1'}</div>
                </div>
                <div>
                    <div class="class-box-divider"></div>
                    <div class="class-box-footer">
                        <span class="class-box-incidents">${incCount} incident${incCount !== 1 ? 's' : ''}</span>
                        <span class="class-box-link">View Roll &rarr;</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function selectClass(classId) {
    activeClassId = classId;
    const cls = myClasses.find(c => c.id === classId);
    if (!cls) return;

    // Highlight selected box
    document.querySelectorAll('.class-box').forEach(b => b.classList.remove('is-active'));
    const selBox = document.getElementById(`box_${classId}`);
    if (selBox) selBox.classList.add('is-active');

    const titleEl = document.getElementById('rollClassTitle');
    if (titleEl) titleEl.textContent = `${cls.label || cls.id} — Class Roll`;

    const subEl = document.getElementById('rollClassSubtitle');
    if (subEl) subEl.textContent = `Enrolled students in ${cls.form || cls.label} • Verified attendance`;

    renderClassRollTable();
}

function filterRollTable() {
    renderClassRollTable();
}

function renderClassRollTable() {
    const tbody = document.getElementById('rollTableBody');
    if (!tbody) return;

    const cls = myClasses.find(c => c.id === activeClassId);
    const query = (document.getElementById('rollSearchInput') ? document.getElementById('rollSearchInput').value : '').toLowerCase().trim();

    let students = allStudents.filter(s => {
        if (!cls) return true;
        if (!s.classId) return false;
        return s.classId.toLowerCase() === cls.id.toLowerCase();
    });

    if (query) {
        students = students.filter(s => {
            const name = (s.name || `${s.firstName || ''} ${s.lastName || ''}`).toLowerCase();
            const id = (s.studentId || s.studentNumber || s.id || '').toLowerCase();
            return name.includes(query) || id.includes(query);
        });
    }

    if (students.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #717682; padding: 2.5rem;">No student records found matching search.</td></tr>`;
        return;
    }

    tbody.innerHTML = students.map(s => {
        const sName = s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'Student Record';
        const sId = s.studentId || s.studentNumber || s.id || 'STU-2026';
        const sForm = s.form || (cls ? cls.form : 'Form 1');

        // Read custom attendance rate if teacher modified it in localStorage
        const localSavedAtt = getStudentSavedAttendance(s.id);
        const attVal = localSavedAtt !== null ? localSavedAtt : ((s.attendance !== undefined && s.attendance !== null) ? Number(s.attendance) : 88);

        const attClass = attVal >= 85 ? 'att-good' : (attVal >= 70 ? 'att-warn' : 'att-risk');
        const incCount = s.incidentCount !== undefined ? s.incidentCount : (allIncidents.filter(i => (i.studentId && i.studentId === s.id) || (i.studentName && i.studentName.toLowerCase() === sName.toLowerCase())).length);

        return `
            <tr>
                <td>
                    <div class="student-cell-name">${sName}</div>
                </td>
                <td>
                    <span class="student-cell-id">${sId}</span>
                </td>
                <td>
                    <span style="font-weight: 600; color: #111;">${sForm}</span>
                </td>
                <td>
                    <span class="att-rate-badge ${attClass}">${attVal}%</span>
                </td>
                <td>
                    <strong style="color: ${incCount > 2 ? '#b91c1c' : '#111'};">${incCount}</strong>
                </td>
                <td style="text-align: right;">
                    <button type="button" class="btn-view-att" onclick="openAttendanceModal('${s.id}')">
                        <span>View</span>
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

// ── ATTENDANCE TICK / UNTICK MINI BOXES LOGIC ─────────────────────────

// How many school days to show per "window" of the navigator
const DAYS_PER_WINDOW = 7;

// How many weeks back/forward to generate (past = -4 weeks, future = +2 weeks)
const PAST_WEEKS  = 4;
const FUTURE_WEEKS = 2;

// Current window offset (0 = most-recent window, -1 = one window earlier, +1 = later)
let daysWindowOffset = 0;

// Full ordered list of school-day slots (Mon-Fri only), generated once per modal open
// Each entry: { date: 'Nov 10', dayName: 'Mon', isoDate: '2026-11-10', isFuture: bool, isPresent: bool }
let allGeneratedDays = [];

/** Build the full 5-month school-day list from database attendance_logs + future slots */
function buildAllSchoolDays(studentId, baseRate, dbLogs = []) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Start 4 calendar months back (5-month window: e.g. Jul 1 – Nov)
    const start = new Date(today.getFullYear(), today.getMonth() - 4, 1);
    start.setHours(0, 0, 0, 0);
    const end = new Date(today.getTime() + FUTURE_WEEKS * 7 * 86400000);

    const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const dayNames   = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

    // 1. Load live database logs first (source of truth)
    const dbMap = {};
    const dbIdMap = {};
    if (Array.isArray(dbLogs)) {
        dbLogs.forEach(l => {
            const dStr = (l.date || '').slice(0, 10);
            if (!dStr) return;
            const stLow = (l.status || '').toLowerCase();
            if (stLow === 'monthly summary') return;
            dbMap[dStr] = (stLow === 'present' || stLow === 'late');
            if (l.id) dbIdMap[dStr] = l.id;
        });
    }

    // 2. Fallback to localStorage only for dates not in dbMap
    let savedMap = {};
    try {
        const raw = localStorage.getItem(`sentinel_att_days_${studentId}`);
        if (raw) {
            const saved = JSON.parse(raw);
            saved.forEach(d => { savedMap[d.isoDate] = d.isPresent; });
        }
    } catch (_) {}

    const result = [];
    const cursor = new Date(start);

    while (cursor <= end) {
        const dow = cursor.getDay();
        if (dow >= 1 && dow <= 5) { // Mon-Fri
            const yyyy = cursor.getFullYear();
            const mm = String(cursor.getMonth() + 1).padStart(2, '0');
            const dd = String(cursor.getDate()).padStart(2, '0');
            const isoDate = `${yyyy}-${mm}-${dd}`;
            const isFuture = cursor > today;
            const dayName  = dayNames[cursor.getDay()];
            const dateLabel = `${monthNames[cursor.getMonth()]} ${cursor.getDate()}`;

            let isPresent;
            if (isFuture) {
                isPresent = false;
            } else if (Object.prototype.hasOwnProperty.call(dbMap, isoDate)) {
                isPresent = dbMap[isoDate];
            } else if (Object.prototype.hasOwnProperty.call(savedMap, isoDate)) {
                isPresent = savedMap[isoDate];
            } else {
                const isGood = baseRate >= 80;
                const dayIdx = result.filter(d => !d.isFuture).length;
                isPresent = true;
                if (!isGood && dayIdx % 5 === 2) isPresent = false;
                if (baseRate < 70 && (dayIdx % 5 === 1 || dayIdx % 5 === 2)) isPresent = false;
            }

            result.push({
                isoDate,
                date: dateLabel,
                dayName,
                isFuture,
                isPresent,
                logId: dbIdMap[isoDate] || `att_${studentId}_${isoDate}`
            });
        }
        cursor.setDate(cursor.getDate() + 1);
    }

    return result;
}

/** Return the slice of allGeneratedDays for the current window */
function getCurrentWindowDays() {
    const total = allGeneratedDays.length;
    // Window 0 = last DAYS_PER_WINDOW entries that include today or earlier
    // Window +1 = shift forward, -1 = shift backward
    const pastOnly = allGeneratedDays.filter(d => !d.isFuture);
    const futureOnly = allGeneratedDays.filter(d => d.isFuture);

    // Anchor: index of the last past day in allGeneratedDays
    const anchorIdx = allGeneratedDays.map(d => !d.isFuture).lastIndexOf(true);

    // Window end index (inclusive) based on offset
    const windowEnd = anchorIdx + (daysWindowOffset * DAYS_PER_WINDOW);
    const windowStart = windowEnd - DAYS_PER_WINDOW + 1;

    const clampedStart = Math.max(0, windowStart);
    const clampedEnd   = Math.min(total - 1, windowEnd);

    return allGeneratedDays.slice(clampedStart, clampedEnd + 1);
}

function getStudentSavedAttendance(studentId) {
    try {
        const raw = localStorage.getItem(`sentinel_att_rate_${studentId}`);
        return raw !== null ? Number(raw) : null;
    } catch {
        return null;
    }
}

async function openAttendanceModal(studentId) {
    const student = allStudents.find(s => s.id === studentId);
    if (!student) return;

    currentEditStudent = student;
    daysWindowOffset = 0; // reset to current window

    const sName = student.name || `${student.firstName || ''} ${student.lastName || ''}`.trim();
    const sId = student.studentId || student.studentNumber || student.id;
    const cls = myClasses.find(c => c.id === activeClassId);

    document.getElementById('modalStudentName').textContent = sName;
    document.getElementById('modalStudentMeta').textContent = `${sId} • ${cls ? cls.label : (student.form || 'Form 1')}`;

    const baseRate = (student.attendance !== undefined && student.attendance !== null) ? Number(student.attendance) : 85;

    // Render immediately, then hydrate from live Supabase 5-month attendance_logs
    allGeneratedDays = buildAllSchoolDays(student.id, baseRate, []);
    currentStudentDays = allGeneratedDays;
    renderDaysMiniBoxes();
    document.getElementById('attendanceModal').classList.add('is-active');

    try {
        const res = await fetch(`${SUPABASE_REST_URL}/attendance_logs?student_id=eq.${encodeURIComponent(student.id)}&order=date.asc`, {
            headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` }
        });
        if (res.ok) {
            const dbLogs = await res.json();
            if (Array.isArray(dbLogs) && dbLogs.length > 0 && currentEditStudent && currentEditStudent.id === student.id) {
                allGeneratedDays = buildAllSchoolDays(student.id, baseRate, dbLogs);
                currentStudentDays = allGeneratedDays;
                renderDaysMiniBoxes();
            }
        }
    } catch (_) {}
}

function closeAttendanceModal() {
    document.getElementById('attendanceModal').classList.remove('is-active');
}

function shiftDaysWindow(direction) {
    daysWindowOffset += direction;
    renderDaysMiniBoxes();
}

function toggleDay(isoDate) {
    const day = allGeneratedDays.find(d => d.isoDate === isoDate);
    if (!day || day.isFuture) return; // future days can't be toggled
    day.isPresent = !day.isPresent;
    renderDaysMiniBoxes();
}

function renderDaysMiniBoxes() {
    const grid = document.getElementById('daysBoxesGrid');
    if (!grid) return;

    // Attendance rate = only past/today days count
    const pastDays = allGeneratedDays.filter(d => !d.isFuture);
    const presentCount = pastDays.filter(d => d.isPresent).length;
    const totalDays = pastDays.length;
    const rate = totalDays > 0 ? Math.round((presentCount / totalDays) * 100) : 0;

    const rateEl = document.getElementById('modalAttRate');
    const countEl = document.getElementById('modalAttCount');

    if (rateEl) {
        rateEl.textContent = `${rate}%`;
        rateEl.className = `strip-rate-val ${rate >= 85 ? 'att-good' : (rate >= 70 ? 'att-warn' : 'att-risk')}`;
    }
    if (countEl) {
        countEl.textContent = `${presentCount} of ${totalDays} sessions attended`;
    }

    // Update window label
    const windowDays = getCurrentWindowDays();
    const labelEl = document.getElementById('daysWindowLabel');
    if (labelEl && windowDays.length > 0) {
        const first = windowDays[0].date;
        const last  = windowDays[windowDays.length - 1].date;
        labelEl.textContent = `${first} – ${last}`;
    }

    // Update arrow buttons
    const prevBtn = document.getElementById('daysPrevBtn');
    const nextBtn = document.getElementById('daysNextBtn');
    const anchorIdx = allGeneratedDays.map(d => !d.isFuture).lastIndexOf(true);
    const minOffset = -Math.floor(anchorIdx / DAYS_PER_WINDOW);
    const maxOffset = Math.floor((allGeneratedDays.length - 1 - anchorIdx) / DAYS_PER_WINDOW);

    if (prevBtn) prevBtn.disabled = daysWindowOffset <= minOffset;
    if (nextBtn) nextBtn.disabled = daysWindowOffset >= maxOffset;

    grid.innerHTML = windowDays.map(d => {
        if (d.isFuture) {
            return `
                <div class="day-box is-future" title="Future date — not yet counted">
                    <span class="day-box-name">${d.dayName}</span>
                    <span class="day-box-date">${d.date}</span>
                    <div class="day-box-check">–</div>
                </div>
            `;
        }
        const cls = d.isPresent ? 'is-present' : 'is-absent';
        const checkSign = d.isPresent ? '✓' : '✕';
        return `
            <div class="day-box ${cls}" onclick="toggleDay('${d.isoDate}')" title="Click to toggle: ${d.dayName} ${d.date}">
                <span class="day-box-name">${d.dayName}</span>
                <span class="day-box-date">${d.date}</span>
                <div class="day-box-check">${checkSign}</div>
            </div>
        `;
    }).join('');
}

async function saveStudentAttendance() {
    if (!currentEditStudent) return;

    // Only count past/today days for the rate
    const pastDays = allGeneratedDays.filter(d => !d.isFuture);
    const presentCount = pastDays.filter(d => d.isPresent).length;
    const totalDays = pastDays.length;
    const newRate = totalDays > 0 ? Math.round((presentCount / totalDays) * 100) : 0;

    // 1. Update in-memory student object
    currentEditStudent.attendance = newRate;

    // 2. Persist full day list (including future placeholder states) in localStorage
    localStorage.setItem(`sentinel_att_rate_${currentEditStudent.id}`, String(newRate));
    localStorage.setItem(`sentinel_att_days_${currentEditStudent.id}`, JSON.stringify(allGeneratedDays));

    // 3. Sync to Supabase attendance_logs + students.attendance + local API
    try {
        const logRows = pastDays.map(d => ({
            id: d.logId || `att_${currentEditStudent.id}_${d.isoDate}`,
            student_id: currentEditStudent.id,
            student_number: currentEditStudent.studentNumber || currentEditStudent.studentId || currentEditStudent.id,
            student_name: currentEditStudent.name || `${currentEditStudent.firstName || ''} ${currentEditStudent.lastName || ''}`.trim(),
            form: currentEditStudent.form || 'Form 1',
            class_id: currentEditStudent.classId || activeClassId || null,
            school_id: currentEditStudent.schoolId || (currentUser && currentUser.schoolId) || 'sch_001',
            date: d.isoDate,
            status: d.isPresent ? 'Present' : 'Absent',
            period: 'Full Day',
            remarks: d.isPresent ? '' : 'Marked Absent via Class Roll'
        }));

        await fetch(`${SUPABASE_REST_URL}/attendance_logs?on_conflict=id,date`, {
            method: 'POST',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json',
                'Prefer': 'resolution=merge-duplicates,return=minimal'
            },
            body: JSON.stringify(logRows)
        }).catch(() => null);

        await fetch(`${SUPABASE_REST_URL}/students?id=eq.${encodeURIComponent(currentEditStudent.id)}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ attendance: newRate })
        }).catch(() => null);

        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        await fetch(`${apiBase}/api/students/${currentEditStudent.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ attendance: newRate })
        }).catch(() => null);
    } catch (_) {}

    if (typeof sentinelBroadcastUpdate === 'function') {
        sentinelBroadcastUpdate('students', { studentId: currentEditStudent.id, attendance: newRate });
    }

    closeAttendanceModal();
    renderClassRollTable();

    showToast(`✓ Attendance updated for ${currentEditStudent.name || 'student'}: ${newRate}%`);
}

function showToast(msg) {
    const toast = document.getElementById('toastNotification');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-visible');
    setTimeout(() => toast.classList.remove('is-visible'), 3200);
}
