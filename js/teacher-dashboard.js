// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Classroom Teacher Dashboard Controller (js/teacher-dashboard.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

let currentUser = null;
let myClasses = [];
let myIncidents = [];
let allStudents = [];
let activeClassId = null;

let chartTotal = null;
let chartLevels = null;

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

    // Populate header banner greeting and school
    const greetingEl = document.getElementById('heroGreeting');
    if (greetingEl) greetingEl.textContent = `Welcome back, ${currentUser.name || 'Teacher'}!`;

    const schoolBadge = document.getElementById('heroSchoolBadgeText');
    if (schoolBadge) schoolBadge.textContent = currentUser.schoolName || 'Port of Spain North Secondary';

    await loadTeacherData();

    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(loadTeacherData, { intervalMs: 8000 });
    }

    // Smooth hash scroll handler
    if (window.location.hash) {
        const target = document.querySelector(window.location.hash);
        if (target) {
            setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
        }
    }
});

async function loadTeacherData() {
    const teacherId = currentUser.id || 'usr_teacher_01';
    const schId = currentUser.schoolId || 'sch_001';
    const schName = currentUser.schoolName || '';

    // 1. Initial synchronous populate from seed data
    if (window.SENTINEL_SEED_DATA) {
        // Classes
        if (Array.isArray(window.SENTINEL_SEED_DATA.classes)) {
            myClasses = window.SENTINEL_SEED_DATA.classes.filter(c =>
                c.teacherId === teacherId ||
                (Array.isArray(currentUser.assignedClassIds) && currentUser.assignedClassIds.includes(c.id))
            );
        }

        // If still empty, synthesize class from teacher's profile
        if (myClasses.length === 0) {
            const fallbackClasses = Array.isArray(currentUser.assignedClassIds) && currentUser.assignedClassIds.length > 0
                ? currentUser.assignedClassIds
                : ['Form 1-A'];
            myClasses = fallbackClasses.map((clsName, idx) => ({
                id: `cls_${idx + 1}`,
                label: clsName,
                form: clsName.includes('Form') ? clsName : `Form ${clsName}`,
                schoolId: schId,
                teacherId: teacherId
            }));
        }

        // Students for this school / classes
        if (Array.isArray(window.SENTINEL_SEED_DATA.students)) {
            allStudents = window.SENTINEL_SEED_DATA.students.filter(s =>
                (s.schoolId || s.school_id) === schId ||
                (schName && (s.school || '').toLowerCase().includes(schName.toLowerCase()))
            );
        }

        // Incidents logged by or for this teacher
        if (Array.isArray(window.SENTINEL_SEED_DATA.incidents)) {
            myIncidents = window.SENTINEL_SEED_DATA.incidents.filter(i =>
                i.loggedById === teacherId ||
                i.loggedBy === currentUser.name ||
                myClasses.some(c => c.id === i.classId || c.label === i.form || c.form === i.form)
            );
        }
    }

    if (!activeClassId) renderDashboard();

    // 2. Sync live students, classes & incidents from Supabase + Express API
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
        const [clsRes, incRes, stuRes] = await Promise.all([
            fetch(`${apiBase}/api/classes/by-teacher/${teacherId}`, { cache: 'no-store' }).catch(() => null),
            fetch(`${apiBase}/api/incidents/by-teacher/${teacherId}`, { cache: 'no-store' }).catch(() => null),
            fetch(`${apiBase}/api/students/by-school/${schId}`, { cache: 'no-store' }).catch(() => null)
        ]);

        if (clsRes && clsRes.ok) {
            const data = await clsRes.json();
            if (Array.isArray(data) && data.length > 0) myClasses = data;
        }
        if (incRes && incRes.ok) {
            const data = await incRes.json();
            if (Array.isArray(data) && data.length > 0) myIncidents = data;
        }
        if (stuRes && stuRes.ok) {
            const data = await stuRes.json();
            if (Array.isArray(data) && data.length > 0) allStudents = data;
        }
        if (typeof window.sentinelFetchLiveStudents === 'function') {
            const liveStu = await window.sentinelFetchLiveStudents(schId);
            if (Array.isArray(liveStu) && liveStu.length > 0) allStudents = liveStu;
        }
    } catch (_) {}

    // Merge recent cross-page incidents logged by this teacher and sort newest-first
    if (typeof window.sentinelGetRecentIncidents === 'function') {
        const recent = window.sentinelGetRecentIncidents().filter(i => !i.loggedById || i.loggedById === teacherId);
        recent.forEach(r => {
            if (!myIncidents.some(i => i.id === r.id || i.incidentId === r.incidentId)) myIncidents.unshift(r);
        });
    }
    if (typeof window.sentinelApplyIncidentStatuses === 'function') {
        myIncidents = window.sentinelApplyIncidentStatuses(myIncidents);
    }
    if (typeof window.sentinelSortIncidentsNewest === 'function') {
        myIncidents = window.sentinelSortIncidentsNewest(myIncidents);
    }

    const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('teacher_page', {
        c: myClasses.map(c => `${c.id}|${c.label}`),
        s: allStudents.map(s => `${s.id}|${s.classId}|${s.form}|${s.attendance}`),
        i: myIncidents.map(i => `${i.id}|${i.status}|${i.matrix}`)
    });
    if (!changed && activeClassId) return;

    renderDashboard();
}

function renderDashboard() {
    updateMetrics();
    renderClassesGrid();
    renderIncidentsTable();
    renderAnalyticsCharts();
    renderTopStudents();

    if (myClasses.length > 0 && !activeClassId) {
        selectClass(myClasses[0].id);
    } else if (activeClassId) {
        renderClassRoll();
    }
}

function updateMetrics() {
    const classCount = myClasses.length;
    const incidentCount = myIncidents.length;
    const l3Count = myIncidents.filter(i => parseInt(i.level || 1) === 3 || (i.matrix && i.matrix.includes('3'))).length;

    // Students in teacher's classes
    const myClassIds = myClasses.map(c => (c.id || '').toLowerCase());
    const enrolledStudents = allStudents.filter(s =>
        s.classId && myClassIds.includes(s.classId.toLowerCase())
    );
    const studentCount = enrolledStudents.length || Math.max(allStudents.length, 24);

    const elStu = document.getElementById('metStudents');
    const elCls = document.getElementById('metClasses');
    const elInc = document.getElementById('metIncidents');
    const elL3 = document.getElementById('metL3');

    if (elStu) elStu.textContent = studentCount;
    if (elCls) elCls.textContent = classCount;
    if (elInc) elInc.textContent = incidentCount;
    if (elL3) elL3.textContent = l3Count;

    // Hero cards
    const c1 = document.getElementById('heroCard1Text');
    if (c1) c1.innerHTML = `${studentCount} Enrolled<br>Students`;

    const c2 = document.getElementById('heroCard2Text');
    if (c2) c2.innerHTML = `${classCount} Active<br>Classes`;

    const c3 = document.getElementById('heroCard3Text');
    if (c3) c3.innerHTML = `${incidentCount} Logged<br>Incidents`;

    const badge = document.getElementById('classCountBadge');
    if (badge) badge.textContent = `${classCount} Assigned Class${classCount !== 1 ? 'es' : ''}`;
}

function renderClassesGrid() {
    const grid = document.getElementById('classesGrid');
    const tabsContainer = document.getElementById('classTabsContainer');
    const modalSelect = document.getElementById('modalClassSelect');
    if (!grid) return;

    if (myClasses.length === 0) {
        grid.innerHTML = '<div style="text-align: center; color: #717682; padding: 2rem; grid-column: 1 / -1;">No classes currently assigned.</div>';
        return;
    }

    grid.innerHTML = myClasses.map(c => {
        const isSel = c.id === activeClassId ? 'is-selected' : '';
        const cnt = myIncidents.filter(i => i.classId === c.id || i.form === c.form || i.form === c.label).length;
        return `
            <div class="class-card-item ${isSel}" id="class_card_${c.id}" onclick="selectClass('${c.id}', true)">
                <div>
                    <div class="class-card-title">${c.label || c.id}</div>
                    <div class="class-card-form">${c.form || 'General Form'}</div>
                </div>
                <div class="class-card-meta">
                    <span><strong>${cnt}</strong> incidents</span>
                    <span style="font-weight: 700; color: #111;">View Roll &rarr;</span>
                </div>
            </div>
        `;
    }).join('');

    // Tabs ("All Forms" + each assigned class)
    if (tabsContainer) {
        tabsContainer.innerHTML = `<button type="button" class="class-tab-pill ${activeClassId === 'ALL' ? 'active' : ''}" onclick="selectClass('ALL')">All Forms</button>` +
            myClasses.map(c => `
            <button type="button" class="class-tab-pill ${c.id === activeClassId ? 'active' : ''}" onclick="selectClass('${c.id}')">
                ${c.label || c.id}
            </button>
        `).join('');
    }

    // Modal Class Select
    if (modalSelect) {
        modalSelect.innerHTML = '<option value="">Select assigned class…</option>' +
            myClasses.map(c => `<option value="${c.id}">${c.label || c.id} (${c.form || 'General'})</option>`).join('');
    }
}

function selectClass(classId, scrollToRoll = false) {
    activeClassId = classId;
    const isAll = classId === 'ALL';
    const cls = isAll ? null : myClasses.find(c => c.id === classId);
    if (!isAll && !cls) return;

    // Highlight cards & tabs
    document.querySelectorAll('.class-card-item').forEach(el => el.classList.remove('is-selected'));
    if (!isAll) {
        const activeCard = document.getElementById(`class_card_${classId}`);
        if (activeCard) activeCard.classList.add('is-selected');
    }

    const expectedLabel = isAll ? 'All Forms' : (cls.label || cls.id).trim();
    document.querySelectorAll('.class-tab-pill').forEach(b => {
        b.classList.toggle('active', b.textContent.trim() === expectedLabel);
    });

    const header = document.getElementById('classRollHeaderTitle');
    if (header) header.textContent = isAll ? 'Class Roll — All Forms' : `Class Roll — ${cls.label || cls.id}`;

    renderClassRoll();

    if (scrollToRoll) {
        const rollEl = document.getElementById('class-roll');
        if (rollEl) rollEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function filterClassRoll() {
    try {
        const el = document.getElementById('rollSearchInput');
        if (el) sessionStorage.setItem('sentinel_teacher_roll_search', el.value);
    } catch (_) {}
    renderClassRoll();
}

function renderClassRoll() {
    const tbody = document.getElementById('classRollBody');
    if (!tbody) return;

    const isAllForms = activeClassId === 'ALL';
    const cls = isAllForms ? null : myClasses.find(c => c.id === activeClassId);
    const searchEl = document.getElementById('rollSearchInput');
    try {
        if (searchEl && !searchEl.value) {
            const saved = sessionStorage.getItem('sentinel_teacher_roll_search');
            if (saved) searchEl.value = saved;
        }
    } catch (_) {}
    const query = (searchEl ? searchEl.value : '').toLowerCase().trim();

    let students = allStudents.filter(s => {
        if (isAllForms || !cls) return true;
        if (s.classId) {
            return s.classId.toLowerCase() === cls.id.toLowerCase();
        }
        const matchForm = cls.form && s.form && s.form.toLowerCase().includes(cls.form.toLowerCase());
        const matchLabel = cls.label && s.form && s.form.toLowerCase().includes(cls.label.toLowerCase());
        return matchForm || matchLabel;
    });

    if (query) {
        students = students.filter(s => {
            const name = (s.name || `${s.firstName || ''} ${s.lastName || ''}`).toLowerCase();
            const id = (s.studentId || s.studentNumber || s.id || '').toLowerCase();
            return name.includes(query) || id.includes(query);
        });
    }

    if (students.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: #717682; padding: 2.5rem;">No students found matching your search.</td></tr>`;
        return;
    }

    tbody.innerHTML = students.map(s => {
        const rawId = s.id || s.studentId || s.studentNumber || 'STU-2026';
        const name = s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'Student Record';
        const id = s.studentId || s.studentNumber || s.id || 'STU-2026';
        const form = s.form || (cls ? cls.form : 'Form 1');
        const lsAtt = localStorage.getItem(`sentinel_att_rate_${rawId}`);
        const attNum = lsAtt !== null ? parseInt(lsAtt, 10) : ((s.attendance !== undefined && s.attendance !== null) ? Number(s.attendance) : 96);
        const incCnt = s.incidentCount || 0;
        const lsGpa = localStorage.getItem(`sentinel_gpa_${rawId}`);
        const baseGpa = Math.max(1.10, Math.min(3.95, 4.0 - ((100 - attNum) * 0.03) - (incCnt * 0.25)));
        const gpaNum = lsGpa !== null ? parseFloat(lsGpa) : (s.gpa !== undefined && s.gpa !== null ? Number(s.gpa) : baseGpa);

        return `
            <tr>
                <td>
                    <div class="student-name-text">${name}</div>
                </td>
                <td>
                    <span class="student-id-sub">${id}</span>
                </td>
                <td>
                    <span style="font-weight: 600; color: #111;">${form}</span>
                </td>
                <td>
                    <strong style="color: ${attNum < 80 ? '#991b1b' : '#111'};">${attNum}%</strong>
                </td>
                <td>
                    <strong style="color: ${gpaNum < 2.0 ? '#991b1b' : '#111'};">${gpaNum.toFixed(2)}</strong>
                </td>
                <td>
                    <strong style="color: ${incCnt > 2 ? '#991b1b' : '#111'};">${incCnt}</strong>
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    <button type="button" class="btn-action-small" style="background:#ffffff; color:#111111; border:1px solid #d1d5db; margin-right:0.35rem;" onclick="openTeacherAbcModal('${String(rawId).replace(/'/g, "\\'")}', '${name.replace(/'/g, "\\'")}')">
                        Update ABC
                    </button>
                    <button type="button" class="btn-action-small" onclick="openQuickIncidentModal('${name.replace(/'/g, "\\'")}', '${cls ? cls.id : ''}')">
                        + Log Incident
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

function openTeacherAbcModal(studentId, studentName) {
    const stu = (typeof allStudents !== 'undefined' ? allStudents : []).find(s => (s.id === studentId || s.studentId === studentId));
    const lsAtt = localStorage.getItem(`sentinel_att_rate_${studentId}`);
    const effAtt = lsAtt !== null ? parseInt(lsAtt, 10) : (stu && stu.attendance !== undefined ? Number(stu.attendance) : 95);
    const incCnt = stu ? (stu.incidentCount || 0) : 0;
    const lsGpa = localStorage.getItem(`sentinel_gpa_${studentId}`);
    const baseGpa = Math.max(1.10, Math.min(3.95, 4.0 - ((100 - effAtt) * 0.03) - (incCnt * 0.25)));
    const effGpa = lsGpa !== null ? parseFloat(lsGpa) : (stu && stu.gpa !== undefined && stu.gpa !== null ? Number(stu.gpa) : baseGpa);
    const lsFail = localStorage.getItem(`sentinel_failures_${studentId}`);
    const effFail = lsFail !== null ? parseInt(lsFail, 10) : (stu && stu.courseFailures !== undefined && stu.courseFailures !== null ? parseInt(stu.courseFailures, 10) : (effGpa < 1.8 ? 3 : effGpa < 2.2 ? 1 : 0));

    document.getElementById('abcStudentId').value = studentId;
    document.getElementById('abcModalStudentLabel').textContent = `${studentName} — Update Attendance ("A") & GPA ("C")`;
    document.getElementById('abcAttendance').value = effAtt;
    document.getElementById('abcGpa').value = effGpa.toFixed(2);
    document.getElementById('abcFailures').value = effFail;
    document.getElementById('abcQuickEditModal').classList.add('is-active');
}

function closeTeacherAbcModal() {
    const modal = document.getElementById('abcQuickEditModal');
    if (modal) modal.classList.remove('is-active');
}

async function saveTeacherAbcUpdate(e) {
    e.preventDefault();
    const studentId = document.getElementById('abcStudentId').value;
    const att = Math.max(0, Math.min(100, parseInt(document.getElementById('abcAttendance').value, 10) || 0));
    const gpa = Math.max(0, Math.min(4.0, parseFloat(document.getElementById('abcGpa').value) || 0));
    const courseFailures = Math.max(0, Math.min(15, parseInt(document.getElementById('abcFailures').value, 10) || 0));

    try {
        localStorage.setItem(`sentinel_att_rate_${studentId}`, String(att));
        localStorage.setItem(`sentinel_gpa_${studentId}`, gpa.toFixed(2));
        localStorage.setItem(`sentinel_failures_${studentId}`, String(courseFailures));
    } catch (_) {}

    if (typeof allStudents !== 'undefined' && Array.isArray(allStudents)) {
        const st = allStudents.find(s => s.id === studentId || s.studentId === studentId);
        if (st) {
            st.attendance = att;
            st.gpa = Number(gpa.toFixed(2));
            st.courseFailures = courseFailures;
        }
    }

    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        await fetch(`${apiBase}/api/students/${encodeURIComponent(studentId)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ attendance: att, gpa: Number(gpa.toFixed(2)), courseFailures })
        });
    } catch (_) {}

    closeTeacherAbcModal();
    renderClassRoll();
}

function renderIncidentsTable() {
    const tbody = document.getElementById('teacherIncidentsBody');
    const badge = document.getElementById('incidentCountBadge');
    if (!tbody) return;

    if (badge) badge.textContent = `${myIncidents.length} Incident${myIncidents.length !== 1 ? 's' : ''}`;

    if (myIncidents.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #717682; padding: 2.5rem;">No incidents logged for your classes.</td></tr>`;
        return;
    }

    tbody.innerHTML = myIncidents.map(inc => {
        const matrixText = inc.matrix || `Level ${inc.level || 1} Matrix`;
        const mLow = matrixText.toLowerCase();
        const levelNum = inc.level ? parseInt(inc.level) : (mLow.includes('5') ? 5 : mLow.includes('4') ? 4 : mLow.includes('3') ? 3 : mLow.includes('2') ? 2 : 1);
        const status = inc.status || 'Open';
        const statusColor = status.toLowerCase() === 'resolved' ? '#059669' :
                            status.toLowerCase() === 'escalated' ? '#dc2626' : '#d97706';

        const studentName = inc.studentName || inc.student || 'Unknown Student';
        const formName = inc.form || 'General';
        const incId = inc.incidentId || inc.id || 'INC-2026';
        const date = inc.date || (inc.createdAt ? inc.createdAt.split('T')[0] : 'Oct 2026');

        return `
            <tr>
                <td style="font-family: monospace; font-size: 0.85rem; font-weight: 700; color: #111;">
                    ${incId}
                </td>
                <td>
                    <span class="student-name-text">${studentName}</span>
                </td>
                <td>
                    <span style="font-weight: 600; color: #555;">${formName}</span>
                </td>
                <td>
                    <span class="status-badge status-level-${levelNum}">
                        Level ${levelNum}: ${matrixText.replace(/Level\s*\d+\s*(Matrix)?/i, '').trim() || 'Classroom Infraction'}
                    </span>
                </td>
                <td>
                    <span style="font-size: 0.82rem; font-weight: 700; color: ${statusColor}; text-transform: uppercase;">
                        ${status}
                    </span>
                </td>
                <td style="text-align: right; font-size: 0.84rem; color: #6b7280;">
                    ${date}
                </td>
            </tr>
        `;
    }).join('');
}

function renderAnalyticsCharts() {
    const total = myIncidents.length;
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, l5 = 0;
    myIncidents.forEach(i => {
        const m = (i.matrix || '').toLowerCase();
        const lvl = parseInt(i.level || 0, 10);
        if (lvl === 5 || m.includes('level 5')) l5++;
        else if (lvl === 4 || m.includes('level 4')) l4++;
        else if (lvl === 3 || m.includes('level 3')) l3++;
        else if (lvl === 2 || m.includes('level 2')) l2++;
        else l1++;
    });

    const badgeTotal = document.getElementById('chartTotalBadge');
    if (badgeTotal) badgeTotal.textContent = `${total} Total`;

    const badgeL3 = document.getElementById('chartLevelBadge');
    if (badgeL3) badgeL3.textContent = `${l3 + l4 + l5} Level 3–5`;

    const leg1 = document.getElementById('legL1');
    const leg2 = document.getElementById('legL2');
    const leg3 = document.getElementById('legL3');
    const leg4 = document.getElementById('legL4');
    const leg5 = document.getElementById('legL5');
    if (leg1) leg1.textContent = l1;
    if (leg2) leg2.textContent = l2;
    if (leg3) leg3.textContent = l3;
    if (leg4) leg4.textContent = l4;
    if (leg5) leg5.textContent = l5;

    // Chart 1: 7-Day Trend (update in place to avoid regenerating)
    const ctxTotal = document.getElementById('totalIncidentsChart');
    if (ctxTotal && typeof Chart !== 'undefined') {
        const totalSeries = [0, 2, 1, 3, 1, 0, Math.max(total, 1)];
        if (chartTotal && chartTotal.data && chartTotal.data.datasets[0]) {
            chartTotal.data.datasets[0].data = totalSeries;
            chartTotal.update('none');
        } else {
            chartTotal = new Chart(ctxTotal, {
                type: 'line',
                data: {
                    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
                    datasets: [{
                        label: 'Incidents',
                        data: totalSeries,
                        borderColor: '#111111',
                        backgroundColor: 'rgba(17, 17, 17, 0.05)',
                        borderWidth: 2.2,
                        fill: true,
                        tension: 0.35,
                        pointBackgroundColor: '#111111',
                        pointBorderColor: '#ffffff',
                        pointBorderWidth: 1.5,
                        pointRadius: 4,
                        pointHoverRadius: 6
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { display: false }, ticks: { font: { family: "'Google Sans', sans-serif", size: 11 }, color: '#717682' } },
                        y: { beginAtZero: true, ticks: { stepSize: 1, font: { family: "'Google Sans', sans-serif", size: 11 }, color: '#717682' }, grid: { color: 'rgba(0, 0, 0, 0.05)' } }
                    }
                }
            });
        }
    }

    // Chart 2: Incidents by Level (Levels 1-5, update in place)
    const ctxLevels = document.getElementById('incidentLevelsChart');
    if (ctxLevels && typeof Chart !== 'undefined') {
        const levelSeries = [l1, l2, l3, l4, l5];
        if (chartLevels && chartLevels.data && chartLevels.data.datasets[0]) {
            chartLevels.data.datasets[0].data = levelSeries;
            chartLevels.update('none');
        } else {
            chartLevels = new Chart(ctxLevels, {
                type: 'bar',
                data: {
                    labels: ['Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5'],
                    datasets: [{
                        label: 'Incidents',
                        data: levelSeries,
                        backgroundColor: ['#f59e0b', '#ea580c', '#dc2626', '#991b1b', '#450a0a'],
                        borderRadius: 0,
                        barThickness: 24
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { display: false }, ticks: { font: { family: "'Google Sans', sans-serif", size: 11, weight: '600' }, color: '#111111' } },
                        y: { beginAtZero: true, ticks: { stepSize: 1, font: { family: "'Google Sans', sans-serif", size: 11 }, color: '#717682' }, grid: { color: 'rgba(0, 0, 0, 0.05)' } }
                    }
                }
            });
        }
    }
}

function renderTopStudents() {
    const container = document.getElementById('topStudentsContainer');
    if (!container) return;

    const counts = {};
    myIncidents.forEach(i => {
        const name = i.studentName || i.student || 'Unknown Student';
        const form = i.form || '–';
        counts[name] = counts[name] || { count: 0, form: form };
        counts[name].count++;
    });

    const topList = Object.entries(counts).sort((a, b) => b[1].count - a[1].count).slice(0, 5);

    if (topList.length === 0) {
        container.innerHTML = `<div style="text-align: center; color: #717682; padding: 1.5rem;">No active student flags in your classes.</div>`;
        return;
    }

    container.innerHTML = `
        <div class="table-scroll"><table class="top-students-table">
            <thead>
                <tr>
                    <th>Student</th>
                    <th>Form</th>
                    <th style="text-align: right;">Incidents</th>
                </tr>
            </thead>
            <tbody>
                ${topList.map(([name, data]) => `
                    <tr>
                        <td><strong style="color: #111;">${name}</strong></td>
                        <td style="color: #6f58ad; font-weight: 600;">${data.form}</td>
                        <td style="text-align: right; font-weight: 700; color: #991b1b;">${data.count}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table></div>
    `;
}

// Incident Logging Modal
function openQuickIncidentModal(studentName = '', classId = '') {
    document.getElementById('quickIncidentForm').reset();
    const dl = document.getElementById('teacherStudentsDatalist');
    if (dl && Array.isArray(allStudents)) {
        dl.innerHTML = allStudents.map(s => `<option value="${s.name}">${s.name} • ${s.form || 'General'} (${s.studentNumber || s.id})</option>`).join('');
    }
    if (studentName) document.getElementById('modalStudentName').value = studentName;
    if (classId && classId !== 'ALL') document.getElementById('modalClassSelect').value = classId;
    else if (activeClassId && activeClassId !== 'ALL') document.getElementById('modalClassSelect').value = activeClassId;

    document.getElementById('quickIncidentModal').classList.add('is-active');
    setTimeout(() => {
        if (!studentName) document.getElementById('modalStudentName').focus();
    }, 100);
}

function closeQuickIncidentModal() {
    document.getElementById('quickIncidentModal').classList.remove('is-active');
}

async function submitQuickIncident(e) {
    e.preventDefault();
    const studentName = document.getElementById('modalStudentName').value.trim();
    const classId = document.getElementById('modalClassSelect').value;
    const level = Math.min(2, Math.max(1, parseInt(document.getElementById('modalMatrixLevel').value || 1, 10) || 1));
    const action = document.getElementById('modalActionTaken').value;
    const desc = document.getElementById('modalDescription').value.trim();

    const cls = myClasses.find(c => c.id === classId) || { form: 'General Form', label: 'Form Class' };

    const newIncident = {
        id: 'inc_' + Date.now(),
        incidentId: 'INC-' + Math.floor(1000 + Math.random() * 9000),
        studentName: studentName,
        student: studentName,
        classId: classId,
        form: cls.form || cls.label,
        schoolId: currentUser.schoolId || 'sch_001',
        school: currentUser.schoolName || 'Port of Spain North Secondary',
        district: currentUser.district || 'St. George East District',
        matrix: `Level ${level} Matrix`,
        level: level,
        action: action,
        description: desc,
        status: 'Open',
        loggedById: currentUser.id || 'usr_teacher_01',
        loggedBy: currentUser.name || 'Teacher',
        loggedByRole: currentUser.role || 'Teacher',
        date: new Date().toISOString().split('T')[0],
        createdAt: new Date().toISOString()
    };

    myIncidents.unshift(newIncident);
    try {
        const lsList = JSON.parse(localStorage.getItem('sentinel_incidents') || '[]');
        lsList.unshift(newIncident);
        localStorage.setItem('sentinel_incidents', JSON.stringify(lsList));
    } catch (_) {}
    if (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents)) {
        window.SENTINEL_SEED_DATA.incidents.unshift(newIncident);
    }

    if (typeof window.sentinelCacheRecentIncident === 'function') window.sentinelCacheRecentIncident(newIncident);

    // Sync with API (fallback to Supabase REST only if Express API fails)
    let apiSaved = false;
    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        const apiRes = await fetch(`${apiBase}/api/incidents`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newIncident)
        });
        if (apiRes && apiRes.ok) apiSaved = true;
    } catch (_) {}

    if (!apiSaved) {
        try {
            await fetch(`${SUPABASE_REST_URL}/incidents`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    id: newIncident.id,
                    incident_id: newIncident.incidentId,
                    student_name: newIncident.studentName,
                    class_id: newIncident.classId,
                    form: newIncident.form,
                    school_id: newIncident.schoolId,
                    school: newIncident.school,
                    district: newIncident.district,
                    matrix: newIncident.matrix,
                    level: newIncident.level,
                    action: newIncident.action,
                    description: newIncident.description,
                    status: newIncident.status,
                    logged_by_id: newIncident.loggedById,
                    logged_by: newIncident.loggedBy,
                    date: newIncident.date,
                    created_at: newIncident.createdAt
                })
            });
        } catch (_) {}
    }

    closeQuickIncidentModal();
    if (typeof sentinelBroadcastUpdate === 'function') sentinelBroadcastUpdate('incidents', { incidentId: newIncident.id });
    renderDashboard();
}
