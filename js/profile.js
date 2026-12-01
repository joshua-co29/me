// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Staff Profile Dossier Controller (js/profile.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
function getStaffInitials(nameStr) {
    const clean = String(nameStr || '')
        .replace(/\b(Mr\.?|Ms\.?|Mrs\.?|Dr\.?|Dean|Principal)\b/gi, '')
        .trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'SE';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function resolveClassLabels(classIds, classesSeed) {
    if (!Array.isArray(classIds) || classIds.length === 0) return 'Assigned Classes';
    const list = Array.isArray(classesSeed) ? classesSeed : [];
    return classIds.map(cid => {
        const match = list.find(c => c.id === cid);
        return match ? (match.label || match.form || cid) : cid;
    }).join(', ');
}

function renderRolePermissions(roleLower) {
    const container = document.getElementById('rolePermissionsList');
    if (!container) return;

    const isTeacher = roleLower.includes('teacher');
    const isCounselor = roleLower.includes('counsel') || roleLower.includes('guidance');

    const items = [
        {
            label: 'Classroom & Compound Incident Reporting',
            sub: isTeacher ? 'Level 1 & Level 2 infractions' : 'Levels 1–5 matrix logging',
            granted: true
        },
        {
            label: 'Student Behavioral Registry',
            sub: isTeacher ? 'Assigned form class rolls' : 'Search & behavioral history dossier',
            granted: !isTeacher
        },
        {
            label: 'Level 3–5 Escalation & Resolution',
            sub: 'Administrative sanctions & status sign-off',
            granted: !isTeacher && !isCounselor
        },
        {
            label: 'Statement of Conduct / SSSD Dossier PDF',
            sub: 'Official Ministry & SSSD export generation',
            granted: !isTeacher
        },
        {
            label: 'Decision Support Risk Engine',
            sub: 'Weighted triage & 30-day non-recidivism evaluation',
            granted: !isTeacher
        }
    ];

    container.innerHTML = items.map(item => `
        <div class="perm-row">
            <div>
                <div class="perm-label">${item.label}</div>
                <div class="perm-sub">${item.sub}</div>
            </div>
            <span class="${item.granted ? 'perm-badge-granted' : 'perm-badge-scoped'}">
                ${item.granted ? 'Granted' : 'View / Tier Scoped'}
            </span>
        </div>
    `).join('');
}

function toggleShowcasePref(btn) {
    const active = btn.classList.toggle('is-active');
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
    const toast = document.getElementById('prefSaveToast');
    if (toast) {
        toast.style.display = 'block';
        clearTimeout(window._prefToastTimer);
        window._prefToastTimer = setTimeout(() => {
            toast.style.display = 'none';
        }, 2400);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const rawSession = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    const seed = window.SENTINEL_SEED_DATA || {};
    const seedUsers = Array.isArray(seed.users) ? seed.users : [];
    const seedSchools = Array.isArray(seed.schools) ? seed.schools : [];
    const seedClasses = Array.isArray(seed.classes) ? seed.classes : [];

    // Fall back cleanly to a sample showcase record if opened without active login
    const isPreviewMode = !(rawSession && rawSession.name);
    let user = rawSession && rawSession.name ? { ...rawSession } : {
        id: 'usr_dean_01',
        name: 'Dean R. Mohammed',
        email: 'dean.mohammed@posns.edu.tt',
        role: 'Dean of Discipline',
        schoolId: 'sch_001',
        coversForms: ['Form 1', 'Form 2', 'Form 3']
    };

    let displayName = user.name || 'Staff Member';
    let role = user.role || 'Staff Member';
    if (displayName.includes('(') && displayName.includes(')')) {
        const match = displayName.match(/^(.*?)\s*\((.*?)\)$/);
        if (match) {
            displayName = match[1].trim();
            if (!user.role) role = match[2].trim();
        }
    }

    // Enrich any missing metadata from seed users & schools
    const matchedSeedUser = seedUsers.find(u =>
        (user.id && u.id === user.id) ||
        (user.email && u.email && u.email.toLowerCase() === user.email.toLowerCase()) ||
        (u.name && u.name.toLowerCase() === displayName.toLowerCase())
    );
    if (matchedSeedUser) {
        user = { ...matchedSeedUser, ...user };
    }

    const staffId = user.id || 'usr_staff';
    const email = user.email || `${displayName.toLowerCase().replace(/[^a-z0-9]/g, '.') }@moe.edu.tt`;
    const roleLower = role.toLowerCase();

    const matchedSchool = seedSchools.find(s =>
        (user.schoolId && s.id === user.schoolId) ||
        (user.schoolName && s.name && s.name.toLowerCase() === user.schoolName.toLowerCase())
    );
    const isMinistry = roleLower.includes('ministry') || roleLower.includes('officer');
    const schoolName = isMinistry
        ? 'Ministry of Education Headquarters'
        : (user.schoolName || (matchedSchool ? matchedSchool.name : 'Port of Spain North Secondary'));
    const districtName = isMinistry
        ? 'National Central Office'
        : (user.district || (matchedSchool ? matchedSchool.district : 'St. George East District'));

    // Populate identity hero & dossier rows
    document.getElementById('profInitials').textContent = getStaffInitials(displayName);
    document.getElementById('profNameDisplay').textContent = displayName;
    document.getElementById('profRoleDisplay').textContent = role;
    document.getElementById('profStaffIdChip').textContent = `ID: ${staffId}`;
    document.getElementById('profEmailChip').textContent = email;

    document.getElementById('fieldFullName').textContent = displayName;
    document.getElementById('fieldStaffId').textContent = staffId;
    document.getElementById('fieldEmail').textContent = email;
    document.getElementById('fieldRole').textContent = role;
    document.getElementById('fieldInstitution').textContent = `${schoolName} · ${districtName}`;
    document.getElementById('profSchoolDisplay').textContent = schoolName;
    document.getElementById('profDistrictDisplay').textContent = districtName;

    if (isPreviewMode) {
        document.getElementById('profStatusValue').textContent = 'Demo Preview';
        document.getElementById('profStatusSub').textContent = 'Sign in with a staff account to load personal credentials';
        document.getElementById('profSessionBadge').textContent = 'Preview Mode';
    }

    const backBtn = document.getElementById('btnBackToDashboard');
    if (backBtn && typeof getDashboardUrl === 'function') {
        backBtn.href = getDashboardUrl({ ...user, role });
    }

    const scopeEl = document.getElementById('fieldScope');
    const accessEl = document.getElementById('fieldAccessLevel');
    const clearanceShortEl = document.getElementById('profClearanceShort');
    const clearanceSubEl = document.getElementById('profClearanceSub');
    const actionsCont = document.getElementById('quickActionsContainer');

    if (roleLower.includes('teacher')) {
        const classText = resolveClassLabels(user.assignedClassIds, seedClasses);
        scopeEl.textContent = `Assigned Classes: ${classText}`;
        accessEl.textContent = 'Class Incident Reporting (Levels 1–2) & Form Roll Access';
        clearanceShortEl.textContent = 'Levels 1–2 Reporting';
        clearanceSubEl.textContent = `Scoped to ${classText}`;
        actionsCont.innerHTML = `
            <a href="teacher-dashboard.html" class="btn-action-outline">Open Teacher Dashboard</a>
            <a href="classes.html" class="btn-action-outline">My Assigned Classes</a>
            <a href="participation-points.html" class="btn-action-outline">Participation Points (PBIS)</a>
            <a href="teacher-dashboard.html#incidents" class="btn-action-outline">Log / View Class Incidents</a>
            <a href="leaderboard.html" class="btn-action-outline">Leaderboard</a>
        `;
    } else if (roleLower.includes('dean')) {
        const forms = (Array.isArray(user.coversForms) && user.coversForms.length > 0)
            ? user.coversForms.join(', ')
            : (user.deanCoverage || 'All Assigned Forms');
        scopeEl.textContent = `Form Jurisdiction: ${forms}`;
        accessEl.textContent = 'Dean of Discipline — Form-Level Resolution & Escalation Clearance';
        clearanceShortEl.textContent = 'Levels 1–5 Resolution';
        clearanceSubEl.textContent = `Coverage: ${forms}`;
        actionsCont.innerHTML = `
            <a href="dean-dashboard.html" class="btn-action-outline">Open Dean Dashboard</a>
            <a href="dean-dashboard.html#incidents" class="btn-action-outline">Incident Reports</a>
            <a href="dean-dashboard.html#students" class="btn-action-outline">Form Students</a>
            <a href="dean-dashboard.html#attendance" class="btn-action-outline">Attendance Monitor</a>
            <a href="engine.html" class="btn-action-outline">Decision Support Engine</a>
        `;
    } else if (roleLower.includes('counsel') || roleLower.includes('guidance')) {
        scopeEl.textContent = `School-Wide Student Welfare & Clinical Interventions (${schoolName})`;
        accessEl.textContent = 'Guidance & Student Support — School-Wide Triage & SSSD Clearance';
        clearanceShortEl.textContent = 'Clinical & SSSD Triage';
        clearanceSubEl.textContent = 'Welfare, Interventions & PDF Dossiers';
        actionsCont.innerHTML = `
            <a href="counselor-dashboard.html" class="btn-action-outline">Open Counselor Dashboard</a>
            <a href="counselor-dashboard.html#welfare" class="btn-action-outline">Student Welfare &amp; Triage</a>
            <a href="counselor-dashboard.html#interventions" class="btn-action-outline">Clinical Intervention Log</a>
            <a href="counselor-dashboard.html#incidents" class="btn-action-outline">School Incidents</a>
            <a href="engine.html" class="btn-action-outline">Decision Support Engine</a>
        `;
    } else if (roleLower.includes('principal')) {
        scopeEl.textContent = `Complete School Oversight & Staff-Class Allocation (${schoolName})`;
        accessEl.textContent = 'Institutional Head — Full School Administrative & Resolution Authority';
        clearanceShortEl.textContent = 'Full School Authority';
        clearanceSubEl.textContent = 'Faculty, Registry & Levels 1–5 Review';
        actionsCont.innerHTML = `
            <a href="principal-dashboard.html" class="btn-action-outline">Open Principal Dashboard</a>
            <a href="principal-dashboard.html#staff-section" class="btn-action-outline">Faculty Allocations</a>
            <a href="principal-dashboard.html#incidents-section" class="btn-action-outline">School Incident Logs</a>
            <a href="students.html" class="btn-action-outline">School Student Roll</a>
            <a href="teachers.html" class="btn-action-outline">Faculty Roster</a>
            <a href="engine.html" class="btn-action-outline">Decision Support Engine</a>
        `;
    } else {
        scopeEl.textContent = 'All Educational Districts & Registered Schools';
        accessEl.textContent = 'National Ministry Level — Full Cross-School Registry & Matrix Access';
        clearanceShortEl.textContent = 'National Clearance';
        clearanceSubEl.textContent = 'All Districts, Clusters & Matrix Levels 1–5';
        actionsCont.innerHTML = `
            <a href="dashboard.html" class="btn-action-outline">National Dashboard</a>
            <a href="students.html" class="btn-action-outline">National Student Registry</a>
            <a href="schools.html" class="btn-action-outline">Registered Schools</a>
            <a href="incidents.html" class="btn-action-outline">National Incident Matrix</a>
            <a href="leaderboard.html" class="btn-action-outline">Leaderboard</a>
            <a href="engine.html" class="btn-action-outline">Decision Support Engine</a>
        `;
    }

    renderRolePermissions(roleLower);
});
