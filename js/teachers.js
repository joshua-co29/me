// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Educator & Staff Directory Controller (js/teachers.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

let allTeachers = [];
let allSchools = [];
let currentUser = null;
let isPrincipal = false;
let userSchoolId = null;
let userSchoolName = null;

document.addEventListener('DOMContentLoaded', initTeachersPage);

async function initTeachersPage() {
    // Check logged in user for Principal view scoping
    currentUser = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    if (currentUser && (currentUser.role || '').toLowerCase().includes('principal')) {
        isPrincipal = true;
        userSchoolId = currentUser.schoolId || currentUser.school_id;
        if (!userSchoolId && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools)) {
            const sch = window.SENTINEL_SEED_DATA.schools.find(s => s.principal === currentUser.id);
            if (sch) userSchoolId = sch.id;
        }
        if (!userSchoolId) userSchoolId = 'sch_001';
        userSchoolName = currentUser.schoolName;
        if (!userSchoolName && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools)) {
            const sch = window.SENTINEL_SEED_DATA.schools.find(s => s.id === userSchoolId);
            if (sch) userSchoolName = sch.name;
        }
        if (!userSchoolName) userSchoolName = 'Port of Spain North Secondary';

        const h1 = document.querySelector('.page-title-banner h1');
        if (h1) h1.textContent = `${userSchoolName} – Faculty & Staff`;
        const sub = document.querySelector('.page-title-banner .page-subtitle');
        if (sub) sub.textContent = `Principal View · ${userSchoolName}`;
    }

    // 1. Initial synchronous load from local seed database
    if (window.SENTINEL_SEED_DATA) {
        allSchools = Array.isArray(window.SENTINEL_SEED_DATA.schools) ? [...window.SENTINEL_SEED_DATA.schools] : [];
        allTeachers = Array.isArray(window.SENTINEL_SEED_DATA.users)
            ? window.SENTINEL_SEED_DATA.users.filter(u => {
                const r = (u.role || '').toLowerCase();
                return r.includes('teacher') || r.includes('dean') || r.includes('principal') || r.includes('counsel');
            })
            : [];
    }

    // Also merge any custom-created accounts from localStorage
    const customUsers = (typeof getCustomUsers === 'function') ? getCustomUsers() : [];
    customUsers.filter(u => {
        const r = (u.role || '').toLowerCase();
        return r.includes('teacher') || r.includes('dean') || r.includes('principal') || r.includes('counsel');
    }).forEach(t => {
        if (!allTeachers.some(x => x.id === t.id)) {
            allTeachers.unshift(t);
        }
    });

    if (isPrincipal && userSchoolId) {
        allTeachers = allTeachers.filter(t => (t.schoolId || t.school_id) === userSchoolId);
    }

    populateSchoolDropdowns();
    renderTeachersTable(allTeachers);
    updateOverviewStats();

    // 2. Sync live data from Express backend or Supabase
    await syncLiveData();
}

async function syncLiveData() {
    try {
        const apiBase = (typeof API_BASE !== 'undefined' ? API_BASE : 'http://localhost:5000');
        const [schRes, tchRes] = await Promise.all([
            fetch(`${apiBase}/api/schools`).catch(() => null),
            fetch(`${apiBase}/api/teachers`).catch(() => null)
        ]);

        if (schRes && schRes.ok) {
            const data = await schRes.json();
            if (Array.isArray(data) && data.length > 0) allSchools = data;
        }
        if (tchRes && tchRes.ok) {
            const data = await tchRes.json();
            if (Array.isArray(data) && data.length > 0) allTeachers = data;
        }
    } catch (_) {
        // Fallback direct to Supabase
        try {
            const [sbSch, sbUsr] = await Promise.all([
                fetch(`${SUPABASE_REST_URL}/schools?select=*`, { headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` } }).catch(() => null),
                fetch(`${SUPABASE_REST_URL}/users?select=*&role=neq.Ministry%20Education%20Officer`, { headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` } }).catch(() => null)
            ]);

            if (sbSch && sbSch.ok) {
                const d = await sbSch.json();
                if (Array.isArray(d) && d.length > 0) allSchools = d;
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

    if (isPrincipal && userSchoolId) {
        allTeachers = allTeachers.filter(t => (t.schoolId || t.school_id) === userSchoolId);
    }

    populateSchoolDropdowns();
    renderTeachersTable(allTeachers);
    updateOverviewStats();
}

function populateSchoolDropdowns() {
    const filterSel = document.getElementById('schoolFilter');
    const newSchSel = document.getElementById('newTeacherSchool');
    const editSchSel = document.getElementById('editTeacherSchool');

    const currentFilter = filterSel ? filterSel.value : '';

    if (isPrincipal && userSchoolId) {
        if (filterSel) {
            filterSel.innerHTML = `<option value="${userSchoolId}">${userSchoolName}</option>`;
            filterSel.value = userSchoolId;
            filterSel.disabled = true;
        }
        if (newSchSel) {
            newSchSel.innerHTML = `<option value="${userSchoolId}" selected>${userSchoolName}</option>`;
            newSchSel.value = userSchoolId;
        }
        if (editSchSel) {
            editSchSel.innerHTML = `<option value="${userSchoolId}" selected>${userSchoolName}</option>` +
                allSchools.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
        }
        return;
    }

    if (filterSel) {
        filterSel.innerHTML = '<option value="">All Schools</option><option value="UNASSIGNED">Unassigned Only</option>' +
            allSchools.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
        filterSel.value = currentFilter;
    }

    const schoolOptions = allSchools.map(s => `<option value="${s.id}">${s.name}</option>`).join('');

    if (newSchSel) {
        newSchSel.innerHTML = '<option value="">Unassigned (Floating Teacher)</option>' + schoolOptions;
    }
    if (editSchSel) {
        editSchSel.innerHTML = '<option value="">Unassigned (Floating Teacher)</option>' + schoolOptions;
    }
}

function updateOverviewStats() {
    const totalEl = document.getElementById('statTotalTeachers');
    const assignedEl = document.getElementById('statAssignedTeachers');
    const unassignedEl = document.getElementById('statUnassignedTeachers');
    const schoolsCoveredEl = document.getElementById('statSchoolsCovered');

    if (isPrincipal) {
        const total = allTeachers.length;
        const teachersCount = allTeachers.filter(t => (t.role || '').toLowerCase().includes('teacher')).length;
        const deansCount = allTeachers.filter(t => (t.role || '').toLowerCase().includes('dean') || (t.role || '').toLowerCase().includes('counsel')).length;

        if (totalEl) totalEl.textContent = total;
        if (assignedEl) assignedEl.textContent = teachersCount;
        if (unassignedEl) unassignedEl.textContent = deansCount;
        if (schoolsCoveredEl) schoolsCoveredEl.textContent = '1';

        const cardLabels = document.querySelectorAll('.stat-card-label');
        const cardSubs = document.querySelectorAll('.stat-card-sub');
        if (cardLabels[0]) cardLabels[0].textContent = 'School Faculty';
        if (cardLabels[1]) cardLabels[1].textContent = 'Active Teachers';
        if (cardLabels[2]) cardLabels[2].textContent = 'Deans & Counselors';
        if (cardLabels[3]) cardLabels[3].textContent = 'School Facility';
        if (cardSubs[3]) cardSubs[3].textContent = userSchoolName || 'Institutional placement';
        return;
    }

    const total = allTeachers.length;
    const assigned = allTeachers.filter(t => t.schoolId || t.school_id).length;
    const unassigned = total - assigned;

    const coveredSchoolIds = new Set(allTeachers.map(t => t.schoolId || t.school_id).filter(Boolean));

    if (totalEl) totalEl.textContent = total;
    if (assignedEl) assignedEl.textContent = assigned;
    if (unassignedEl) unassignedEl.textContent = unassigned;
    if (schoolsCoveredEl) schoolsCoveredEl.textContent = coveredSchoolIds.size;
}

function getRoleBadgeClass(role) {
    const r = (role || '').toLowerCase();
    if (r.includes('principal')) return 'role-principal';
    if (r.includes('dean')) return 'role-dean';
    if (r.includes('counsel') || r.includes('guidance')) return 'role-counselor';
    if (r.includes('teacher')) return 'role-teacher';
    return 'role-default';
}

function renderTeachersTable(teachers) {
    const tbody = document.getElementById('teachersTableBody');
    const counter = document.getElementById('recordCounterText');
    if (!tbody) return;

    if (teachers.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 2.5rem; color: #71717a;">No staff found matching your filters.</td></tr>`;
        if (counter) counter.textContent = 'Showing 0 staff';
        return;
    }

    if (counter) counter.textContent = `Showing ${teachers.length} staff member${teachers.length !== 1 ? 's' : ''}`;

    tbody.innerHTML = teachers.map(t => {
        const sId = t.schoolId || t.school_id;
        const sch = allSchools.find(s => s.id === sId);
        const schoolName = sch ? sch.name : 'Unassigned';

        const subjs = Array.isArray(t.subjects) ? t.subjects : (t.subjects ? [t.subjects] : ['General Studies']);
        const initials = (t.name || 'T').split(' ').map(p => p[0]).filter(Boolean).slice(-2).join('');

        return `
            <tr>
                <td>
                    <div class="teacher-cell">
                        <div class="teacher-avatar">${initials}</div>
                        <div class="teacher-info">
                            <span class="teacher-name">${t.name}</span>
                            <span class="teacher-role-tag">${t.role || 'Teacher'}</span>
                        </div>
                    </div>
                </td>
                <td>
                    <span class="role-badge ${getRoleBadgeClass(t.role)}">${t.role || 'Teacher'}</span>
                </td>
                <td style="color: #52525b; font-family: monospace; font-size: 0.88rem;">
                    ${t.email}
                </td>
                <td>
                    <span class="school-badge ${!sId ? 'school-badge-unassigned' : ''}">
                        ${schoolName}
                    </span>
                </td>
                <td>
                    ${subjs.map(s => `<span class="subject-tag">${s}</span>`).join('')}
                </td>
                <td style="text-align: right;">
                    <div class="actions-cell">
                        <button type="button" class="btn-action-edit" onclick="openEditTeacherModal('${t.id}')">
                            Edit
                        </button>
                        <button type="button" class="btn-action-login-info" onclick="viewTeacherLoginInfo('${t.id}')">
                            View Login Information
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function filterTeachers() {
    const query = (document.getElementById('teacherSearchInput').value || '').toLowerCase().trim();
    const schoolId = document.getElementById('schoolFilter').value;
    const subject = document.getElementById('subjectFilter').value;

    const filtered = allTeachers.filter(t => {
        const name = (t.name || '').toLowerCase();
        const email = (t.email || '').toLowerCase();
        const subjs = Array.isArray(t.subjects) ? t.subjects.join(' ').toLowerCase() : String(t.subjects || '').toLowerCase();

        const matchQuery = !query || name.includes(query) || email.includes(query) || subjs.includes(query);

        let matchSchool = true;
        const tSchoolId = t.schoolId || t.school_id;
        if (schoolId === 'UNASSIGNED') {
            matchSchool = !tSchoolId;
        } else if (schoolId) {
            matchSchool = tSchoolId === schoolId;
        }

        let matchSubject = true;
        if (subject) {
            matchSubject = subjs.includes(subject.toLowerCase());
        }

        return matchQuery && matchSchool && matchSubject;
    });

    renderTeachersTable(filtered);
}

function resetFilters() {
    document.getElementById('teacherSearchInput').value = '';
    document.getElementById('schoolFilter').value = isPrincipal ? (userSchoolId || '') : '';
    document.getElementById('subjectFilter').value = '';
    renderTeachersTable(allTeachers);
}

// ===== CREATE NEW TEACHER MODAL LOGIC =====
function openCreateTeacherModal() {
    document.getElementById('teacherFormError').style.display = 'none';
    document.getElementById('createTeacherForm').reset();
    document.getElementById('newTeacherPassword').value = 'demo1234';
    if (isPrincipal && userSchoolId) {
        const schEl = document.getElementById('newTeacherSchool');
        if (schEl) schEl.value = userSchoolId;
    }
    document.getElementById('createTeacherModal').classList.add('is-active');
    setTimeout(() => document.getElementById('newTeacherName').focus(), 100);
}

function closeCreateTeacherModal() {
    document.getElementById('createTeacherModal').classList.remove('is-active');
}

function autoSuggestEmail(nameVal) {
    const emailInput = document.getElementById('newTeacherEmail');
    if (!emailInput || !nameVal) return;

    const parts = nameVal.trim().split(' ').filter(Boolean);
    if (parts.length >= 2) {
        const first = parts[0].replace(/[^a-zA-Z]/g, '').toLowerCase();
        const last = parts[parts.length - 1].replace(/[^a-zA-Z]/g, '').toLowerCase();
        emailInput.value = `${first[0]}.${last}@posns.edu.tt`;
    }
}

async function handleCreateTeacher(e) {
    e.preventDefault();
    const errBox = document.getElementById('teacherFormError');
    errBox.style.display = 'none';

    const name = document.getElementById('newTeacherName').value.trim();
    const email = document.getElementById('newTeacherEmail').value.trim().toLowerCase();
    const password = document.getElementById('newTeacherPassword').value.trim();
    const schoolId = document.getElementById('newTeacherSchool').value || null;
    const role = document.getElementById('newTeacherRole').value || 'Teacher';
    const assignedClass = document.getElementById('newTeacherClass').value.trim();

    const checkedBoxes = document.querySelectorAll('input[name="subjectCheck"]:checked');
    const subjects = Array.from(checkedBoxes).map(cb => cb.value);
    if (subjects.length === 0) subjects.push('General Studies');

    // ── VALIDATIONS ──
    if (!name || name.length < 3) {
        errBox.textContent = 'Please enter teacher full name (minimum 3 characters).';
        errBox.style.display = 'block';
        return;
    }

    if (!email || !email.includes('@') || !email.includes('.')) {
        errBox.textContent = 'Please enter a valid educational email address.';
        errBox.style.display = 'block';
        return;
    }

    const dup = allTeachers.find(t => t.email && t.email.toLowerCase() === email);
    if (dup) {
        errBox.textContent = `A teacher account with email "${email}" already exists.`;
        errBox.style.display = 'block';
        return;
    }

    if (!password || password.length < 6) {
        errBox.textContent = 'Initial password must be at least 6 characters.';
        errBox.style.display = 'block';
        return;
    }

    const submitBtn = document.getElementById('btnSubmitTeacher');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account…';

    const newTeacherObj = {
        id: 'usr_teacher_' + Date.now(),
        name: name,
        email: email,
        password: password,
        role: role,
        schoolId: schoolId,
        school_id: schoolId,
        subjects: subjects,
        assignedClassIds: assignedClass ? [assignedClass] : [],
        createdAt: new Date().toISOString()
    };

    // 1. Sync via Express API
    try {
        const apiBase = (typeof API_BASE !== 'undefined' ? API_BASE : 'http://localhost:5000');
        await fetch(`${apiBase}/api/teachers`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name,
                email,
                password,
                role: newTeacherObj.role,
                schoolId,
                subjects,
                assignedClassIds: newTeacherObj.assignedClassIds
            })
        });
    } catch (_) {}

    // 2. Direct online Supabase insert
    try {
        await fetch(`${SUPABASE_REST_URL}/users`, {
            method: 'POST',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                id: newTeacherObj.id,
                name: newTeacherObj.name,
                email: newTeacherObj.email,
                role: newTeacherObj.role,
                school_id: newTeacherObj.schoolId,
                subjects: newTeacherObj.subjects,
                assigned_class_ids: newTeacherObj.assignedClassIds
            })
        });
    } catch (_) {}

    // 3. Save to localStorage custom users so teacher can immediately log in
    if (typeof saveCustomUser === 'function') {
        saveCustomUser(newTeacherObj);
    }

    // Update local memory and view
    allTeachers.unshift(newTeacherObj);
    renderTeachersTable(allTeachers);
    updateOverviewStats();

    submitBtn.disabled = false;
    submitBtn.textContent = 'Create Teacher Account';
    closeCreateTeacherModal();

    showToast(`✓ Teacher account created for ${name}! Password: ${password}`);
}

// ===== EDIT TEACHER MODAL LOGIC =====
function openEditTeacherModal(teacherId) {
    const teacher = allTeachers.find(t => t.id === teacherId);
    if (!teacher) return;

    document.getElementById('editTeacherId').value = teacher.id;
    document.getElementById('editTeacherName').value = teacher.name;
    document.getElementById('editTeacherEmail').value = teacher.email;
    document.getElementById('editTeacherSchool').value = teacher.schoolId || teacher.school_id || '';

    // Pre-fill Role dropdown
    const editRoleSel = document.getElementById('editTeacherRole');
    if (editRoleSel) editRoleSel.value = teacher.role || 'Teacher';

    const subjs = Array.isArray(teacher.subjects) ? teacher.subjects.join(', ') : (teacher.subjects || '');
    document.getElementById('editTeacherSubjects').value = subjs;

    const classes = Array.isArray(teacher.assignedClassIds) ? teacher.assignedClassIds.join(', ') : '';
    document.getElementById('editTeacherClass').value = classes;

    document.getElementById('editTeacherError').style.display = 'none';
    document.getElementById('editTeacherModal').classList.add('is-active');
}

function closeEditTeacherModal() {
    document.getElementById('editTeacherModal').classList.remove('is-active');
}

async function handleSaveTeacherEdit(e) {
    e.preventDefault();
    const id = document.getElementById('editTeacherId').value;
    const name = document.getElementById('editTeacherName').value.trim();
    const email = document.getElementById('editTeacherEmail').value.trim().toLowerCase();
    const schoolId = document.getElementById('editTeacherSchool').value || null;
    const roleSel = document.getElementById('editTeacherRole');
    const subjsRaw = document.getElementById('editTeacherSubjects').value;
    const subjects = subjsRaw.split(',').map(s => s.trim()).filter(Boolean);
    const classesRaw = document.getElementById('editTeacherClass').value;
    const assignedClassIds = classesRaw.split(',').map(s => s.trim()).filter(Boolean);

    const teacher = allTeachers.find(t => t.id === id);
    if (!teacher) return;

    teacher.name = name;
    teacher.email = email;
    teacher.role = (roleSel && roleSel.value) ? roleSel.value : (teacher.role || 'Teacher');
    teacher.schoolId = schoolId;
    teacher.school_id = schoolId;
    teacher.subjects = subjects.length > 0 ? subjects : ['General Studies'];
    teacher.assignedClassIds = assignedClassIds;

    // 1. Sync via Express API
    try {
        const apiBase = (typeof API_BASE !== 'undefined' ? API_BASE : 'http://localhost:5000');
        await fetch(`${apiBase}/api/teachers/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, role: teacher.role, schoolId, subjects: teacher.subjects, assignedClassIds })
        });
    } catch (_) {}

    // 2. Sync to Supabase
    try {
        await fetch(`${SUPABASE_REST_URL}/users?id=eq.${id}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: teacher.name,
                email: teacher.email,
                role: teacher.role,
                school_id: schoolId,
                subjects: teacher.subjects,
                assigned_class_ids: teacher.assignedClassIds
            })
        });
    } catch (_) {}

    if (typeof saveCustomUser === 'function') {
        saveCustomUser(teacher);
    }

    renderTeachersTable(allTeachers);
    updateOverviewStats();
    closeEditTeacherModal();
    showToast(`✓ Updated profile for ${teacher.name}`);
}

let _currentInfoTeacher = null;

function viewTeacherLoginInfo(teacherId) {
    const teacher = allTeachers.find(t => t.id === teacherId);
    if (!teacher) return;

    _currentInfoTeacher = teacher;

    const nameEl = document.getElementById('infoTeacherName');
    const avatarEl = document.getElementById('infoAvatar');
    const schoolEl = document.getElementById('infoTeacherSchool');
    const emailInput = document.getElementById('infoEmailVal');
    const passInput = document.getElementById('infoPasswordVal');
    const passBtn = document.getElementById('btnToggleInfoPass');

    if (nameEl) nameEl.textContent = teacher.name;
    if (avatarEl) {
        const initials = (teacher.name || 'T').split(' ').map(p => p[0]).filter(Boolean).slice(-2).join('');
        avatarEl.textContent = initials;
    }

    const sId = teacher.schoolId || teacher.school_id;
    const sch = allSchools.find(s => s.id === sId);
    if (schoolEl) schoolEl.textContent = sch ? `${sch.name} • ${sch.district || ''}` : 'Unassigned (No school assigned)';

    if (emailInput) emailInput.value = teacher.email;
    if (passInput) {
        passInput.value = teacher.password || 'demo1234';
        passInput.type = 'password';
    }
    if (passBtn) passBtn.textContent = 'Show';

    const modal = document.getElementById('viewLoginInfoModal');
    if (modal) modal.classList.add('is-active');
}

function closeLoginInfoModal() {
    const modal = document.getElementById('viewLoginInfoModal');
    if (modal) modal.classList.remove('is-active');
    _currentInfoTeacher = null;
}

function toggleInfoPasswordVisibility() {
    const passInput = document.getElementById('infoPasswordVal');
    const passBtn = document.getElementById('btnToggleInfoPass');
    if (!passInput) return;

    if (passInput.type === 'password') {
        passInput.type = 'text';
        if (passBtn) passBtn.textContent = 'Hide';
    } else {
        passInput.type = 'password';
        if (passBtn) passBtn.textContent = 'Show';
    }
}

function copyLoginField(fieldId, msg) {
    const el = document.getElementById(fieldId);
    if (!el) return;

    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(el.value).then(() => {
            showToast('✓ ' + msg);
        }).catch(() => {
            fallbackCopy(el, msg);
        });
    } else {
        fallbackCopy(el, msg);
    }
}

function fallbackCopy(el, msg) {
    el.select();
    document.execCommand('copy');
    showToast('✓ ' + msg);
}

function directLoginFromModal() {
    if (!_currentInfoTeacher) return;
    localStorage.setItem('sentinel_user', JSON.stringify(_currentInfoTeacher));
    window.location.href = 'teacher-dashboard.html';
}

function showToast(msg) {
    const toast = document.getElementById('toastNotification');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-show');
    setTimeout(() => toast.classList.remove('is-show'), 3500);
}

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
}
