// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Schools Registry & Staff Assignment Controller (js/schools.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

let allSchools = [];
let allStudents = [];
let allTeachers = [];
let allIncidents = [];
let activeSchool = null;

function getSchoolBoard(sch) {
    if (!sch) return 'government';
    if (sch.board) {
        return sch.board.toLowerCase().includes('denominational') || sch.board.toLowerCase().includes('assisted')
            ? 'denominational' : 'government';
    }
    const name = (sch.name || '').toLowerCase();
    const denomTerms = ['anglican', 'catholic', 'rc ', 'r.c.', 'presbyterian', 'sdms', 'hindu', 'asja', 'muslim', 'methodist', 'moravian', 'baptist', 'vedic', 'convent', 'presentation', 'naparima', 'bishop', 'fatima', 'hillview', 'trinity', 'st. '];
    return denomTerms.some(t => name.includes(t)) ? 'denominational' : 'government';
}

function computeSchoolDMSMetrics(sch) {
    const schStudents = allStudents.filter(s =>
        (s.schoolId && s.schoolId === sch.id) ||
        (s.school && sch.name && s.school.toLowerCase().trim() === sch.name.toLowerCase().trim())
    );
    const schIncidents = allIncidents.filter(inc =>
        (inc.schoolId && inc.schoolId === sch.id) ||
        (inc.school && sch.name && inc.school.toLowerCase().trim() === sch.name.toLowerCase().trim())
    );
    const denom = Math.max(schStudents.length, 5);
    const avgAtt = schStudents.length > 0
        ? schStudents.reduce((sum, s) => sum + (Number(s.attendance) || 90), 0) / schStudents.length
        : 92;
    const resolvedCnt = schIncidents.filter(i => (i.status || '').toLowerCase() === 'resolved').length;
    const resRate = schIncidents.length > 0 ? (resolvedCnt / schIncidents.length) * 100 : 100;
    const highSevCnt = schIncidents.filter(i => (parseInt(i.level || 1, 10) >= 3) && (i.status || '').toLowerCase() !== 'resolved').length;
    const incPerCap = schIncidents.length / denom;

    const rawDms = (avgAtt * 0.65) + (resRate * 0.25) - (incPerCap * 18) - (highSevCnt * 4) + 10;
    const dmsScore = Math.max(15, Math.min(99, Math.round(rawDms)));
    return {
        enrolledCount: schStudents.length,
        avgAtt: Math.round(avgAtt),
        incidentCount: schIncidents.length,
        highSevCnt,
        dmsScore,
        isPositiveDeviant: dmsScore >= 82
    };
}

function renderDMSAndSSSDAnalytics() {
    const leadersEl = document.getElementById('dmsLeadersList');
    const boardEl = document.getElementById('boardComparisonSummary');
    const sssdEl = document.getElementById('sssdPriorityList');
    if (!leadersEl || !sssdEl) return;

    const evaluated = allSchools.map(sch => ({
        school: sch,
        board: getSchoolBoard(sch),
        ...computeSchoolDMSMetrics(sch)
    })).sort((a, b) => b.dmsScore - a.dmsScore);

    if (evaluated.length === 0) {
        leadersEl.textContent = 'No school analytics available yet.';
        sssdEl.textContent = 'No district severity records available.';
        return;
    }

    leadersEl.innerHTML = evaluated.slice(0, 4).map((item, idx) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:0.45rem 0; border-bottom:1px solid #f1f5f9;">
            <div>
                <strong>#${idx + 1} ${item.school.name}</strong>
                <span style="display:block; font-size:0.74rem; color:#6b7280;">${item.board === 'denominational' ? 'Government-Assisted (Denominational)' : 'Government (State)'} • ${item.avgAtt}% Att.</span>
            </div>
            <span style="padding:0.2rem 0.55rem; font-size:0.76rem; font-weight:800; background:${item.isPositiveDeviant ? '#dcfce7' : '#f4f4f5'}; color:${item.isPositiveDeviant ? '#166534' : '#111111'};">
                DMS ${item.dmsScore}/100 ${item.isPositiveDeviant ? '★ Model' : ''}
            </span>
        </div>
    `).join('');

    const govSchools = evaluated.filter(e => e.board === 'government');
    const denSchools = evaluated.filter(e => e.board === 'denominational');
    const govAvg = govSchools.length ? Math.round(govSchools.reduce((a, b) => a + b.dmsScore, 0) / govSchools.length) : 0;
    const denAvg = denSchools.length ? Math.round(denSchools.reduce((a, b) => a + b.dmsScore, 0) / denSchools.length) : 0;
    if (boardEl) {
        boardEl.innerHTML = `<strong>Board Benchmark Parity:</strong> Government State Avg: <strong>${govAvg}/100</strong> (${govSchools.length} schools) &nbsp;|&nbsp; Gov.-Assisted Denominational Avg: <strong>${denAvg}/100</strong> (${denSchools.length} schools)`;
    }

    // District SSSD Deployment Priority
    const distMap = {};
    evaluated.forEach(item => {
        const d = item.school.district || 'Unassigned District';
        if (!distMap[d]) distMap[d] = { district: d, highSev: 0, totalInc: 0, dmsSum: 0, count: 0 };
        distMap[d].highSev += item.highSevCnt;
        distMap[d].totalInc += item.incidentCount;
        distMap[d].dmsSum += item.dmsScore;
        distMap[d].count++;
    });
    const districts = Object.values(distMap).map(d => ({
        ...d,
        avgDms: Math.round(d.dmsSum / Math.max(1, d.count)),
        priorityScore: (d.highSev * 15) + d.totalInc + (100 - Math.round(d.dmsSum / Math.max(1, d.count)))
    })).sort((a, b) => b.priorityScore - a.priorityScore);

    sssdEl.innerHTML = districts.slice(0, 4).map(d => {
        const urgent = d.highSev >= 2 || d.avgDms < 72;
        return `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:0.45rem 0; border-bottom:1px solid #f1f5f9;">
                <div>
                    <strong>${d.district}</strong>
                    <span style="display:block; font-size:0.74rem; color:#6b7280;">${d.highSev} Open L3–L5 Critical Cases • Avg DMS ${d.avgDms}</span>
                </div>
                <span style="padding:0.2rem 0.55rem; font-size:0.74rem; font-weight:700; text-transform:uppercase; background:#f4f4f5; color:#111111;">
                    ${urgent ? 'Deploy SSSD Team' : 'Routine Support'}
                </span>
            </div>
        `;
    }).join('');
}

document.addEventListener('DOMContentLoaded', initSchoolsPage);

async function initSchoolsPage() {
    // 1. Initial load from local seed database
    if (window.SENTINEL_SEED_DATA) {
        allSchools = Array.isArray(window.SENTINEL_SEED_DATA.schools) ? [...window.SENTINEL_SEED_DATA.schools] : [];
        allStudents = Array.isArray(window.SENTINEL_SEED_DATA.students) ? [...window.SENTINEL_SEED_DATA.students] : [];
        allIncidents = Array.isArray(window.SENTINEL_SEED_DATA.incidents) ? [...window.SENTINEL_SEED_DATA.incidents] : [];
        allTeachers = Array.isArray(window.SENTINEL_SEED_DATA.users)
            ? window.SENTINEL_SEED_DATA.users.filter(u => (u.role || '').toLowerCase().includes('teacher'))
            : [];
    }

    try {
        const lsInc = JSON.parse(localStorage.getItem('sentinel_incidents') || '[]');
        if (Array.isArray(lsInc)) allIncidents = [...lsInc, ...allIncidents];
    } catch (_) {}

    // Include any locally created custom users
    const customUsers = (typeof getCustomUsers === 'function') ? getCustomUsers() : [];
    customUsers.filter(u => (u.role || '').toLowerCase().includes('teacher')).forEach(t => {
        if (!allTeachers.some(x => x.id === t.id)) {
            allTeachers.unshift(t);
        }
    });

    renderSchoolsTable(allSchools);
    updateOverviewStats();
    renderDMSAndSSSDAnalytics();

    // 2. Fetch live data from backend API or Supabase
    await syncLiveData();
}

async function syncLiveData() {
    try {
        // Try backend API first
        const apiBase = (typeof API_BASE !== 'undefined' ? API_BASE : 'http://localhost:5000');
        const [schRes, stuRes, usrRes, incRes] = await Promise.all([
            fetch(`${apiBase}/api/schools`).catch(() => null),
            fetch(`${apiBase}/api/students`).catch(() => null),
            fetch(`${apiBase}/api/teachers`).catch(() => null),
            fetch(`${apiBase}/api/incidents`).catch(() => null)
        ]);

        if (schRes && schRes.ok) {
            const data = await schRes.json();
            if (Array.isArray(data) && data.length > 0) allSchools = data;
        }
        if (stuRes && stuRes.ok) {
            const data = await stuRes.json();
            if (Array.isArray(data) && data.length > 0) allStudents = data;
        }
        if (usrRes && usrRes.ok) {
            const data = await usrRes.json();
            if (Array.isArray(data) && data.length > 0) allTeachers = data;
        }
        if (incRes && incRes.ok) {
            const data = await incRes.json();
            if (Array.isArray(data) && data.length > 0) allIncidents = data;
        }
    } catch (_) {
        // Fallback direct to Supabase
        try {
            const [sbSch, sbStu, sbUsr] = await Promise.all([
                fetch(`${SUPABASE_REST_URL}/schools?select=*`, { headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` } }).catch(() => null),
                fetch(`${SUPABASE_REST_URL}/students?select=*`, { headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` } }).catch(() => null),
                fetch(`${SUPABASE_REST_URL}/users?select=*&role=ilike.*teacher*`, { headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` } }).catch(() => null)
            ]);

            if (sbSch && sbSch.ok) {
                const d = await sbSch.json();
                if (Array.isArray(d) && d.length > 0) allSchools = d;
            }
            if (sbStu && sbStu.ok) {
                const d = await sbStu.json();
                if (Array.isArray(d) && d.length > 0) allStudents = d;
            }
            if (sbUsr && sbUsr.ok) {
                const d = await sbUsr.json();
                if (Array.isArray(d) && d.length > 0) {
                    allTeachers = d.map(u => ({
                        id: u.id,
                        name: u.name,
                        email: u.email,
                        role: u.role,
                        schoolId: u.school_id || u.schoolId,
                        subjects: u.subjects || [],
                        assignedClassIds: u.assigned_class_ids || []
                    }));
                }
            }
        } catch (_) {}
    }

    renderSchoolsTable(allSchools);
    updateOverviewStats();
    renderDMSAndSSSDAnalytics();
}

function updateOverviewStats() {
    const totalSchoolsEl = document.getElementById('statTotalSchools');
    const totalStudentsEl = document.getElementById('statTotalStudents');
    const totalTeachersEl = document.getElementById('statTotalTeachers');
    const totalDistrictsEl = document.getElementById('statTotalDistricts');

    if (totalSchoolsEl) totalSchoolsEl.textContent = allSchools.length;
    if (totalStudentsEl) totalStudentsEl.textContent = allStudents.length;
    if (totalTeachersEl) totalTeachersEl.textContent = allTeachers.length;

    const districts = new Set(allSchools.map(s => s.district).filter(Boolean));
    if (totalDistrictsEl) totalDistrictsEl.textContent = districts.size || 7;
}

function renderSchoolsTable(schools) {
    const tbody = document.getElementById('schoolsTableBody');
    const counter = document.getElementById('recordCounterText');
    if (!tbody) return;

    if (schools.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 2.5rem; color: #71717a;">No schools found matching the selected filters.</td></tr>`;
        if (counter) counter.textContent = 'Showing 0 schools';
        return;
    }

    if (counter) counter.textContent = `Showing ${schools.length} school${schools.length !== 1 ? 's' : ''}`;

    tbody.innerHTML = schools.map(sch => {
        // Count students enrolled at this school
        const dms = computeSchoolDMSMetrics(sch);
        const enrolledCount = dms.enrolledCount;
        const board = getSchoolBoard(sch);

        // Count teachers assigned to this school
        const teacherCount = allTeachers.filter(t =>
            (t.schoolId && t.schoolId === sch.id) ||
            (t.school_id && t.school_id === sch.id)
        ).length;

        const isSecondary = (sch.type || '').toLowerCase() === 'secondary';

        return `
            <tr>
                <td>
                    <div class="school-name-cell">
                        <span class="school-title">${sch.name}</span>
                        <span class="school-address">${sch.address || 'Address on record'}</span>
                    </div>
                </td>
                <td>
                    <span class="type-badge ${isSecondary ? 'type-secondary' : 'type-primary'}">
                        ${isSecondary ? 'Secondary' : 'Primary'}
                    </span>
                </td>
                <td>
                    <div style="font-size:0.8rem; font-weight:700; color:#111111;">
                        ${board === 'denominational' ? 'Gov.-Assisted (Denom.)' : 'Government (State)'}
                    </div>
                    <span style="display:inline-block; margin-top:3px; font-size:0.74rem; font-weight:700; padding:1px 6px; background:${dms.isPositiveDeviant ? '#dcfce7' : '#f4f4f5'}; color:${dms.isPositiveDeviant ? '#166534' : '#374151'};">
                        DMS Resilience: ${dms.dmsScore}/100${dms.isPositiveDeviant ? ' ★' : ''}
                    </span>
                </td>
                <td style="font-weight: 500; color: #3f3f46;">
                    ${sch.district || 'Unassigned District'}
                </td>
                <td style="font-weight: 600; color: #18181b;">
                    ${sch.principal || 'Administrative Head'}
                </td>
                <td style="text-align: center;">
                    <span class="count-pill">${enrolledCount}</span>
                </td>
                <td style="text-align: center;">
                    <span class="count-pill ${teacherCount > 0 ? 'count-pill-active' : ''}">${teacherCount}</span>
                </td>
                <td style="text-align: right;">
                    <button type="button" class="btn-view-school" onclick="openViewModal('${sch.id}')">
                        View Staff &amp; Details
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

function filterSchools() {
    const query = (document.getElementById('schoolSearchInput').value || '').toLowerCase().trim();
    const district = document.getElementById('districtFilter').value;
    const type = document.getElementById('typeFilter').value;
    const board = (document.getElementById('boardFilter') ? document.getElementById('boardFilter').value : '');

    const filtered = allSchools.filter(sch => {
        const name = (sch.name || '').toLowerCase();
        const address = (sch.address || '').toLowerCase();
        const matchQuery = !query || name.includes(query) || address.includes(query);
        const matchDistrict = !district || sch.district === district;
        const matchType = !type || (sch.type || '').toLowerCase() === type.toLowerCase();
        const matchBoard = !board || getSchoolBoard(sch) === board;
        return matchQuery && matchDistrict && matchType && matchBoard;
    });

    renderSchoolsTable(filtered);
}

function resetFilters() {
    document.getElementById('schoolSearchInput').value = '';
    document.getElementById('districtFilter').value = '';
    document.getElementById('typeFilter').value = '';
    if (document.getElementById('boardFilter')) document.getElementById('boardFilter').value = '';
    renderSchoolsTable(allSchools);
}

// ===== VIEW SCHOOL & TEACHERS MODAL LOGIC =====
function openViewModal(schoolId) {
    activeSchool = allSchools.find(s => s.id === schoolId);
    if (!activeSchool) return;

    document.getElementById('modalSchoolName').textContent = activeSchool.name;
    document.getElementById('modalSchoolDetails').textContent = `${activeSchool.district || 'General District'} • ${activeSchool.address || ''}`;
    document.getElementById('modalPrincipalName').textContent = activeSchool.principal || 'Administrative Head';

    const enrolledCount = allStudents.filter(s =>
        (s.schoolId && s.schoolId === activeSchool.id) ||
        (s.school && s.school.toLowerCase().trim() === activeSchool.name.toLowerCase().trim())
    ).length;
    document.getElementById('modalStudentCount').textContent = enrolledCount;

    renderSchoolStaffList();
    document.getElementById('viewSchoolModal').classList.add('is-active');
}

function closeViewModal() {
    document.getElementById('viewSchoolModal').classList.remove('is-active');
    activeSchool = null;
}

function renderSchoolStaffList() {
    if (!activeSchool) return;
    const tbody = document.getElementById('schoolStaffTableBody');
    const teacherCountEl = document.getElementById('modalTeacherCount');

    const assignedTeachers = allTeachers.filter(t =>
        (t.schoolId && t.schoolId === activeSchool.id) ||
        (t.school_id && t.school_id === activeSchool.id)
    );

    if (teacherCountEl) teacherCountEl.textContent = assignedTeachers.length;

    if (assignedTeachers.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: #71717a; padding: 2rem;">No teachers currently assigned to this school facility. Click "+ Add Teacher to School" to assign staff.</td></tr>`;
        return;
    }

    tbody.innerHTML = assignedTeachers.map(t => {
        const subjs = Array.isArray(t.subjects) ? t.subjects : (t.subjects ? [t.subjects] : ['General Studies']);
        return `
            <tr>
                <td style="font-weight: 700; color: #111111;">
                    ${t.name}
                </td>
                <td style="color: #64748b;">
                    ${t.email}
                </td>
                <td>
                    ${subjs.map(s => `<span class="subject-pill">${s}</span>`).join('')}
                </td>
                <td style="text-align: right;">
                    <button type="button" class="btn-remove-teacher" onclick="removeTeacherFromSchool('${t.id}', '${escapeHtml(t.name)}')">
                        Remove
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

// ===== ASSIGN EXISTING TEACHER SUB-MODAL LOGIC =====
function openAssignTeacherModal() {
    if (!activeSchool) return;
    document.getElementById('assignTargetSchoolLabel').textContent = `Assign teacher to ${activeSchool.name}`;
    document.getElementById('assignErrorBanner').style.display = 'none';
    document.getElementById('selectedTeacherPreview').style.display = 'none';

    const select = document.getElementById('selectTeacherToAssign');
    select.innerHTML = '<option value="">Choose a teacher from directory…</option>';

    // Show all teachers with their current school status
    allTeachers.forEach(t => {
        const isAlreadyHere = (t.schoolId === activeSchool.id || t.school_id === activeSchool.id);
        if (!isAlreadyHere) {
            const currentSch = allSchools.find(s => s.id === (t.schoolId || t.school_id));
            const schName = currentSch ? currentSch.name : 'Unassigned';
            const opt = document.createElement('option');
            opt.value = t.id;
            opt.textContent = `${t.name} • (${schName}) — ${t.email}`;
            select.appendChild(opt);
        }
    });

    document.getElementById('assignTeacherModal').classList.add('is-active');
}

function closeAssignTeacherModal() {
    document.getElementById('assignTeacherModal').classList.remove('is-active');
}

function previewSelectedTeacher() {
    const select = document.getElementById('selectTeacherToAssign');
    const preview = document.getElementById('selectedTeacherPreview');
    const teacherId = select.value;
    if (!teacherId) {
        preview.style.display = 'none';
        return;
    }

    const teacher = allTeachers.find(t => t.id === teacherId);
    if (!teacher) return;

    document.getElementById('previewTeacherName').textContent = teacher.name;
    document.getElementById('previewTeacherEmail').textContent = teacher.email;
    const currentSch = allSchools.find(s => s.id === (teacher.schoolId || teacher.school_id));
    document.getElementById('previewTeacherCurrentSchool').textContent = `Currently: ${currentSch ? currentSch.name : 'Unassigned (No school)'}`;
    preview.style.display = 'block';
}

async function handleAssignTeacher(e) {
    e.preventDefault();
    if (!activeSchool) return;

    const teacherId = document.getElementById('selectTeacherToAssign').value;
    if (!teacherId) {
        const errBox = document.getElementById('assignErrorBanner');
        errBox.textContent = 'Please choose a teacher from the list.';
        errBox.style.display = 'block';
        return;
    }

    const teacher = allTeachers.find(t => t.id === teacherId);
    if (!teacher) return;

    teacher.schoolId = activeSchool.id;
    teacher.school_id = activeSchool.id;

    // 1. Sync via local Express API
    try {
        const apiBase = (typeof API_BASE !== 'undefined' ? API_BASE : 'http://localhost:5000');
        await fetch(`${apiBase}/api/schools/${activeSchool.id}/teachers`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ teacherId })
        });
    } catch (_) {}

    // 2. Sync to Supabase
    try {
        await fetch(`${SUPABASE_REST_URL}/users?id=eq.${teacherId}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ school_id: activeSchool.id })
        });
    } catch (_) {}

    // 3. Save to custom users in localStorage
    if (typeof saveCustomUser === 'function') {
        saveCustomUser(teacher);
    }

    closeAssignTeacherModal();
    renderSchoolStaffList();
    renderSchoolsTable(allSchools);
    showToast(`✓ Assigned ${teacher.name} to ${activeSchool.name}`);
}

async function removeTeacherFromSchool(teacherId, teacherName) {
    if (!activeSchool) return;
    const confirmed = confirm(`Remove ${teacherName} from ${activeSchool.name} staff list?\n\nThe teacher account will remain in the system as unassigned.`);
    if (!confirmed) return;

    const teacher = allTeachers.find(t => t.id === teacherId);
    if (teacher) {
        teacher.schoolId = null;
        teacher.school_id = null;
    }

    // 1. Sync via Express API
    try {
        const apiBase = (typeof API_BASE !== 'undefined' ? API_BASE : 'http://localhost:5000');
        await fetch(`${apiBase}/api/schools/${activeSchool.id}/teachers/${teacherId}`, {
            method: 'DELETE'
        });
    } catch (_) {}

    // 2. Sync to Supabase
    try {
        await fetch(`${SUPABASE_REST_URL}/users?id=eq.${teacherId}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ school_id: null })
        });
    } catch (_) {}

    // 3. Update custom users in localStorage
    if (teacher && typeof saveCustomUser === 'function') {
        saveCustomUser(teacher);
    }

    renderSchoolStaffList();
    renderSchoolsTable(allSchools);
    showToast(`✓ Removed ${teacherName} from ${activeSchool.name}`);
}

function showToast(msg) {
    const toast = document.getElementById('toastNotification');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-show');
    setTimeout(() => toast.classList.remove('is-show'), 3200);
}

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
}
