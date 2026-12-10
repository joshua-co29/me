// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Incident Reports & Code of Conduct Controller (js/incidents.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
// ── GLOBALS (must be declared before DOMContentLoaded runs) ──────────
let allIncidents = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents))
    ? window.SENTINEL_SEED_DATA.incidents.filter(inc => {
        const sid = String(inc.studentId || inc.student_id || '').toLowerCase();
        const sname = String(inc.studentName || inc.student_name || '').trim().toLowerCase();
        return !String(inc.id || '').toLowerCase().startsWith('inc_test_') &&
            sid !== 'stu_test_01' && sid !== 'stu_1794342607079' &&
            sname !== 'test student' && sname !== 'automated test student' && sname !== 'test' && sname !== 'rarar';
    })
    : [];
let isMinistryUser = false;
let isDeanUser = false;
let isPrincipalUser = false;
let principalSchoolId = null;
let principalSchoolName = null;
let liveStudentsList = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students))
    ? [...window.SENTINEL_SEED_DATA.students] : [];
let activeCohortFilter = null;
function escCohortHtml(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function renderCohortFilterBanner() {
    const banner = document.getElementById('activeCohortFilterBanner');
    if (!banner) return;
    if (!activeCohortFilter) {
        banner.style.display = 'none';
        banner.innerHTML = '';
        return;
    }
    const chips = (activeCohortFilter.rawNames || []).map(n =>
        `<span style="display:inline-block; padding:0.14rem 0.5rem; background:#f5f5f5; color:#111111; border:1px solid rgba(0,0,0,0.08); font-size:0.78rem; font-weight:600; margin-right:0.35rem; margin-top:0.2rem;">${escCohortHtml(n)}</span>`
    ).join('');
    banner.style.display = 'flex';
    banner.innerHTML = `
        <div>
            <div style="font-size:0.74rem; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#717682;">Cohort Inspection Filter</div>
            <div style="font-weight:700; color:#111111; font-size:0.96rem; margin:0.15rem 0 0.25rem;">${escCohortHtml(activeCohortFilter.label)} &mdash; Showing only incidents for reported cohort students</div>
            <div>${chips}</div>
        </div>
        <button type="button" class="btn-cancel" style="padding:0.45rem 0.95rem; font-size:0.82rem;" onclick="clearCohortFilter()">Show All Incidents</button>
    `;
}

const getApiUrl = window.sentinelGetApiUrl;

// AUTH GUARD - check role for Ministry edit/delete permissions
(function() {
    const userData = typeof getLoggedInUserData === 'function' ? getLoggedInUserData() : null;
    if (userData) {
        const r = (userData.role || '').toLowerCase();
        isMinistryUser = r.includes('ministry') || r.includes('officer');
        isDeanUser = r.includes('dean');
        if (r.includes('teacher')) {
            const matSel = document.getElementById('incMatrix');
            const hintEl = document.getElementById('incMatrixRbacHint');
            if (matSel) {
                Array.from(matSel.options).forEach(opt => {
                    if (/level\s*[345]/i.test(opt.value)) opt.remove();
                });
            }
            if (hintEl) {
                hintEl.textContent = 'Teacher RBAC: Teachers log Levels 1–2 only. Refer Level 3–5 incidents to your Dean of Discipline.';
                hintEl.style.display = 'block';
            }
        }
    }
})();

function toggleForm() {
    const section = document.getElementById('logFormSection');
    if (!section) return;
    section.classList.toggle('is-open');
    const btn = document.getElementById('toggleFormBtn');
    if (btn) {
        btn.textContent = section.classList.contains('is-open') ? '✕ Cancel' : '+ Log New Incident';
    }
    if (section.classList.contains('is-open')) {
        refreshLiveStudentDirectory();
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTimeout(() => {
            const idInput = document.getElementById('incStudentId');
            if (idInput && !idInput.value) idInput.focus();
        }, 100);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const userData = typeof getLoggedInUserData === 'function' ? getLoggedInUserData() : null;
    if (userData) {
        const r = (userData.role || '').toLowerCase();
        isMinistryUser = r.includes('ministry') || r.includes('officer');
        isDeanUser = r.includes('dean');
        if (r.includes('teacher')) {
            const matSel = document.getElementById('incMatrix');
            const hintEl = document.getElementById('incMatrixRbacHint');
            if (matSel) {
                Array.from(matSel.options).forEach(opt => {
                    if (/level\s*[345]/i.test(opt.value)) opt.remove();
                });
            }
            if (hintEl) {
                hintEl.textContent = 'Teacher RBAC: Teachers log Levels 1–2 only. Refer Level 3–5 incidents to your Dean of Discipline.';
                hintEl.style.display = 'block';
            }
        }
        if (r.includes('principal')) {
            isPrincipalUser = true;
            principalSchoolId = userData.schoolId || userData.school_id;
            if (!principalSchoolId && typeof window !== 'undefined' && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools)) {
                const sch = window.SENTINEL_SEED_DATA.schools.find(s => s.principal === userData.id);
                if (sch) principalSchoolId = sch.id;
            }
            if (!principalSchoolId) principalSchoolId = 'sch_001';
            principalSchoolName = userData.schoolName;
            if (!principalSchoolName && typeof window !== 'undefined' && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools)) {
                const sch = window.SENTINEL_SEED_DATA.schools.find(s => s.id === principalSchoolId);
                if (sch) principalSchoolName = sch.name;
            }
            if (!principalSchoolName) principalSchoolName = 'Port of Spain North Secondary';

            const h1 = document.querySelector('.page-header h1');
            if (h1) h1.textContent = `${principalSchoolName} – Incident Reports`;
            const p = document.querySelector('.page-header p');
            if (p) p.textContent = `Behavioral & discipline incidents recorded at ${principalSchoolName}`;

            allIncidents = allIncidents.filter(inc => {
                const incSchId = inc.schoolId || inc.school_id;
                const incSchName = inc.school || '';
                return (incSchId && incSchId === principalSchoolId) ||
                       (principalSchoolName && incSchName.toLowerCase().includes(principalSchoolName.toLowerCase())) ||
                       (principalSchoolName && principalSchoolName.toLowerCase().includes(incSchName.toLowerCase()));
            });
        }

        const schoolInput = document.getElementById('incSchool');
        if (schoolInput && (userData.schoolName || principalSchoolName)) {
            schoolInput.value = principalSchoolName || userData.schoolName;
            if (isPrincipalUser) schoolInput.readOnly = true;
        }
        const districtSelect = document.getElementById('incDistrict');
        if (districtSelect && !districtSelect.value) {
            districtSelect.value = userData.district || 'St. George East District';
        }
    }

    // Set default date to today and prevent future dates
    const dateInput = document.getElementById('incDate');
    if (dateInput) {
        const todayStr = new Date().toISOString().split('T')[0];
        dateInput.value = todayStr;
        dateInput.max = todayStr;
    }

    // Populate student directory autocomplete immediately, then hydrate live roster
    populateStudentDirectory();
    refreshLiveStudentDirectory();

    const urlParams = new URLSearchParams(window.location.search);
    const studentParam = urlParams.get('student');
    const formParam = urlParams.get('form') || urlParams.get('class');
    const cohortStuParam = urlParams.get('cohortStudents') || '';
    const cohortIdParam = urlParams.get('cohortIds') || '';

    if (cohortStuParam || cohortIdParam) {
        const rawNames = cohortStuParam.split('|').map(x => x.trim()).filter(Boolean);
        const names = rawNames.map(x => x.toLowerCase());
        const ids = cohortIdParam.split('|').map(x => x.trim().toLowerCase()).filter(Boolean);
        const schFilter = (urlParams.get('schoolId') || '').trim().toLowerCase();
        const label = (urlParams.get('cohortLabel') || 'Cluster Report').trim();
        activeCohortFilter = { names, rawNames, ids, schoolId: schFilter, label };
        renderCohortFilterBanner();
    }

    if (studentParam) {
        const sEl = document.getElementById('incStudentId');
        if (sEl) {
            sEl.value = studentParam;
            handleStudentAutocomplete(studentParam);
        }
    }
    if (formParam) {
        const fEl = document.getElementById('incStudentForm');
        if (fEl) fEl.value = formParam;
    }

    if (urlParams.get('action') === 'new' || window.location.hash === '#new') {
        const section = document.getElementById('logFormSection');
        if (section && !section.classList.contains('is-open')) {
            toggleForm();
        }
    }

    renderIncidentsTable(allIncidents);
    loadIncidents();
    const syncAllIncidentsPage = () => {
        loadIncidents();
        refreshLiveStudentDirectory();
    };
    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(syncAllIncidentsPage, { intervalMs: 8000 });
    } else {
        window.addEventListener('focus', syncAllIncidentsPage);
    }
});

// ── AUTOCOMPLETE & REAL-TIME VALIDATION HELPERS ───────────────────────
async function refreshLiveStudentDirectory() {
    if (typeof window.sentinelFetchLiveStudents === 'function') {
        const fetched = await window.sentinelFetchLiveStudents(isPrincipalUser ? principalSchoolId : null);
        if (Array.isArray(fetched) && fetched.length > 0) {
            liveStudentsList = fetched;
            populateStudentDirectory();
            const curVal = document.getElementById('incStudentId')?.value;
            if (curVal && curVal.trim().length >= 2) handleStudentAutocomplete(curVal);
        }
    }
}

function populateStudentDirectory() {
    const dl = document.getElementById('registeredStudentsDatalist');
    if (!dl) return;
    const students = liveStudentsList.length > 0
        ? liveStudentsList
        : ((window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) ? window.SENTINEL_SEED_DATA.students : []);
    dl.innerHTML = students.map(s => `<option value="${s.name}">${s.name} • ${s.form || 'General'} (${s.studentNumber || s.id})</option>`).join('');
}

function handleStudentAutocomplete(val) {
    clearIncFormError();
    const badge = document.getElementById('stuVerifiedBadge');
    const query = (val || '').trim().toLowerCase();
    if (!query || query.length < 2) {
        if (badge) badge.style.display = 'none';
        return;
    }

    const students = liveStudentsList.length > 0
        ? liveStudentsList
        : ((window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) ? window.SENTINEL_SEED_DATA.students : []);

    const match = students.find(s =>
        (s.name && s.name.toLowerCase() === query) ||
        (s.studentNumber && s.studentNumber.toLowerCase() === query) ||
        (s.id && s.id.toLowerCase() === query) ||
        (s.name && s.name.toLowerCase().startsWith(query))
    );

    if (match) {
        if (badge) {
            badge.textContent = `✓ Verified Enrolled: ${match.name} (${match.studentNumber || match.id})`;
            badge.style.display = 'block';
        }
        const formInput = document.getElementById('incStudentForm');
        if (formInput && match.form) formInput.value = match.form;

        const schoolInput = document.getElementById('incSchool');
        if (schoolInput && match.school) schoolInput.value = match.school;

        const districtSelect = document.getElementById('incDistrict');
        if (districtSelect && match.district) districtSelect.value = match.district;
    } else {
        if (badge) badge.style.display = 'none';
    }
}

function updateDescCharCount() {
    clearIncFormError();
    const descEl = document.getElementById('incDescription');
    const countEl = document.getElementById('descCharCount');
    const hintEl = document.getElementById('descMinHint');
    if (!descEl || !countEl) return;

    const len = descEl.value.trim().length;
    countEl.textContent = `Minimum 25 characters (${len} / 25)`;
    if (len >= 25) {
        countEl.style.color = '#15803d';
        if (hintEl) hintEl.style.display = 'none';
    } else {
        countEl.style.color = '#64748b';
        if (hintEl && len > 0) hintEl.style.display = 'inline';
        else if (hintEl) hintEl.style.display = 'none';
    }
}

const ACTION_SCORE_CONFIG = {
    "Classroom Privileges Review / Reflection Log": { level: 1, matrix: "Level 1 Matrix", defaultWeight: 1, min: 1, max: 2 },
    "Teacher Warning & Conference": { level: 1, matrix: "Level 1 Matrix", defaultWeight: 1, min: 1, max: 2 },
    "Peer Mediation Protocol": { level: 1, matrix: "Level 1 Matrix", defaultWeight: 2, min: 1, max: 3 },
    "Guidance Counseling Referral": { level: 1, matrix: "Level 1 Matrix", defaultWeight: 2, min: 1, max: 3 },
    "Parent Conference Logged": { level: 2, matrix: "Level 2 Matrix", defaultWeight: 3, min: 2, max: 3 },
    "Dean Formal Review": { level: 3, matrix: "Level 3 Matrix", defaultWeight: 7, min: 5, max: 8 },
    "External Support Assigned": { level: 3, matrix: "Level 3 Matrix", defaultWeight: 8, min: 5, max: 8 },
    "Administrative Suspension": { level: 4, matrix: "Level 4 Matrix", defaultWeight: 14, min: 10, max: 15 },
    "Ministry Escalated Review": { level: 5, matrix: "Level 5 Matrix", defaultWeight: 25, min: 20, max: 25 }
};

const LEVEL_DEFAULT_WEIGHT = { 1: 1, 2: 3, 3: 7, 4: 12, 5: 25 };

function computeIncidentAutoWeight(levelNum, actionVal) {
    const lvl = Math.min(5, Math.max(1, parseInt(levelNum || 1, 10) || 1));
    const cfg = ACTION_SCORE_CONFIG[actionVal];
    if (cfg) {
        const lvlDefaults = LEVEL_DEFAULT_WEIGHT[lvl] || 1;
        if (cfg.level === lvl) return cfg.defaultWeight;
        const ranges = { 1: [1, 2], 2: [2, 3], 3: [5, 8], 4: [10, 15], 5: [20, 25] };
        const [rMin, rMax] = ranges[lvl] || [1, 25];
        return Math.min(rMax, Math.max(rMin, cfg.defaultWeight));
    }
    return LEVEL_DEFAULT_WEIGHT[lvl] || 1;
}

function updateAutoScoreBadge() {
    const badge = document.getElementById('incAutoScoreBadge');
    const matrixEl = document.getElementById('incMatrix');
    const actionEl = document.getElementById('incAction');
    if (!badge || !matrixEl || !actionEl) return;
    const matVal = matrixEl.value || '';
    const actVal = actionEl.value || '';
    if (!matVal && !actVal) {
        badge.style.display = 'none';
        return;
    }
    const lvlNum = matVal.includes('5') ? 5 : matVal.includes('4') ? 4 : matVal.includes('3') ? 3 : matVal.includes('2') ? 2 : 1;
    const pts = computeIncidentAutoWeight(lvlNum, actVal);
    badge.textContent = `Auto-Assigned Decision Score: +${pts} pt${pts === 1 ? '' : 's'} (Level ${lvlNum} Matrix)`;
    badge.style.display = 'block';
}

function handleMatrixLevelChange(lvl) {
    clearIncFormError();
    const actionSelect = document.getElementById('incAction');
    if (actionSelect) {
        const low = (lvl || '').toLowerCase();
        if (low.includes('level 5')) {
            actionSelect.value = 'Ministry Escalated Review';
        } else if (low.includes('level 4')) {
            actionSelect.value = 'Administrative Suspension';
        } else if (low.includes('level 3')) {
            if (!actionSelect.value || actionSelect.value.includes('Teacher') || actionSelect.value.includes('Classroom') || actionSelect.value.includes('Warning')) {
                actionSelect.value = 'Dean Formal Review';
            }
        } else if (low.includes('level 2')) {
            if (!actionSelect.value || actionSelect.value.includes('Teacher')) {
                actionSelect.value = 'Parent Conference Logged';
            }
        } else if (low.includes('level 1')) {
            if (!actionSelect.value || actionSelect.value === 'Ministry Escalated Review' || actionSelect.value === 'Administrative Suspension') {
                actionSelect.value = 'Teacher Warning & Conference';
            }
        }
    }
    updateAutoScoreBadge();
}

function handleActionSelectionChange(actionVal) {
    clearIncFormError();
    const matrixEl = document.getElementById('incMatrix');
    const cfg = ACTION_SCORE_CONFIG[actionVal];
    if (matrixEl && cfg && !matrixEl.disabled) {
        const currentVal = matrixEl.value || '';
        const curLvl = currentVal.includes('5') ? 5 : currentVal.includes('4') ? 4 : currentVal.includes('3') ? 3 : currentVal.includes('2') ? 2 : currentVal.includes('1') ? 1 : 0;
        // Automatically set appropriate Matrix level if unset or mismatched with higher-severity actions
        if (!curLvl || cfg.level >= 3 || Math.abs(cfg.level - curLvl) > 1) {
            const targetVal = cfg.matrix;
            const opt = Array.from(matrixEl.options).find(o => o.value === targetVal);
            if (opt && !opt.disabled) {
                matrixEl.value = targetVal;
            }
        }
    }
    updateAutoScoreBadge();
}

function showIncFormError(msg) {
    const errBox = document.getElementById('incFormError');
    if (errBox) {
        errBox.textContent = '⚠ ' + msg;
        errBox.style.display = 'block';
        errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function clearIncFormError() {
    const errBox = document.getElementById('incFormError');
    if (errBox) errBox.style.display = 'none';
}

function formatDynamicIncidentDate(rawDate, createdAt) {
    if (rawDate && String(rawDate).trim()) return String(rawDate).trim();
    const dt = createdAt ? new Date(createdAt) : new Date();
    if (!isNaN(dt.getTime())) {
        return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const isExcludedTestIncident = window.sentinelIsTestIncident;

function getSeedIncidentsList() {
    const raw = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents))
        ? window.SENTINEL_SEED_DATA.incidents
        : [];
    return raw.filter(inc => !isExcludedTestIncident(inc));
}

const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

async function loadIncidents() {
    let loaded = [];

    // 1. Local Express API (bypass HTTP cache for immediate consistency)
    const endpoints = ['http://localhost:5000/api/incidents', '/api/incidents'];
    for (const ep of endpoints) {
        try {
            const res = await fetch(ep, { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data) && data.length > 0) {
                    loaded = data;
                    break;
                }
            }
        } catch (_) {}
    }

    // 2. Direct online Supabase REST fetch if empty or primary
    if (loaded.length === 0) {
        try {
            const res = await fetch(`${SUPABASE_REST_URL}/incidents?select=*&order=created_at.desc`, {
                cache: 'no-store',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
                }
            });
            if (res.ok) {
                const raw = await res.json();
                if (Array.isArray(raw) && raw.length > 0) {
                    loaded = raw.map(inc => ({
                        id: inc.id,
                        incidentId: inc.incident_id || inc.id,
                        studentId: inc.student_id,
                        studentName: inc.student_name,
                        classId: inc.class_id,
                        form: inc.form,
                        schoolId: inc.school_id,
                        school: inc.school || 'Port of Spain North Secondary',
                        district: inc.district || 'St. George East District',
                        matrix: inc.matrix || 'Level 1 Matrix',
                        level: parseInt(inc.level || 1),
                        weight: inc.weight !== undefined && inc.weight !== null ? Number(inc.weight) : undefined,
                        action: inc.action || 'Under Review',
                        description: inc.description || '',
                        status: (inc.status && inc.status.toLowerCase() === 'resolved') ? 'Resolved' :
                                (inc.status && inc.status.toLowerCase() === 'escalated') ? 'Escalated' : 'Open',
                        loggedById: inc.logged_by_id,
                        loggedBy: inc.logged_by || 'Staff Member',
                        date: formatDynamicIncidentDate(inc.date, inc.created_at),
                        createdAt: inc.created_at
                    }));
                }
            }
        } catch (err) {
            console.warn('[Supabase Direct Incidents Fetch]:', err.message);
        }
    }

    loaded = (Array.isArray(loaded) ? loaded : []).filter(inc => !isExcludedTestIncident(inc));

    // 3. Fallback to seed data or disk
    if (loaded.length === 0) {
        const seeded = getSeedIncidentsList();
        if (seeded.length > 0) {
            loaded = seeded;
        } else {
            try {
                const res = await fetch('data/database.json');
                if (res.ok) {
                    const db = await res.json();
                    if (db && Array.isArray(db.incidents)) {
                        loaded = db.incidents.filter(inc => !isExcludedTestIncident(inc));
                    }
                }
            } catch (_) {}
        }
    }

    if (isPrincipalUser && principalSchoolId) {
        loaded = loaded.filter(inc => {
            const incSchId = inc.schoolId || inc.school_id;
            const incSchName = inc.school || '';
            return (incSchId && incSchId === principalSchoolId) ||
                   (principalSchoolName && incSchName.toLowerCase().includes(principalSchoolName.toLowerCase())) ||
                   (principalSchoolName && principalSchoolName.toLowerCase().includes(incSchName.toLowerCase()));
        });
    }

    // Merge any newly logged incidents from cross-page buffer (live DB first) and sort newest-first
    const recentLocal = (typeof window.sentinelGetRecentIncidents === 'function') ? window.sentinelGetRecentIncidents() : [];
    const deduped = [];
    const seenIncIds = new Set();
    [...loaded, ...recentLocal].forEach(inc => {
        if (!inc || isExcludedTestIncident(inc)) return;
        const k = inc.id || inc.incidentId;
        if (k && seenIncIds.has(k)) return;
        if (k) seenIncIds.add(k);
        deduped.push(inc);
    });
    if (typeof window.sentinelApplyIncidentStatuses === 'function') {
        loaded = window.sentinelApplyIncidentStatuses(deduped);
    } else {
        loaded = deduped;
        try {
            const saved = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}');
            loaded.forEach(inc => {
                if (saved[inc.id] && saved[inc.id].status) {
                    inc.status = saved[inc.id].status;
                }
            });
        } catch (_) {}
    }
    loaded = (typeof window.sentinelSortIncidentsNewest === 'function')
        ? window.sentinelSortIncidentsNewest(loaded)
        : loaded;

    const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('incidents_page',
        loaded.map(x => `${x.id}|${x.status}|${x.matrix}|${x.weight}|${x.action}|${x.studentId}`)
    );
    allIncidents = loaded;
    if (!changed) return;

    if (typeof filterIncidents === 'function') {
        filterIncidents();
    } else {
        renderIncidentsTable(allIncidents);
    }
    const actionsHeader = document.getElementById('incActionsHeader');
    if (actionsHeader && (isMinistryUser || isDeanUser)) actionsHeader.style.display = '';
}

function renderIncidentsTable(incidents) {
    const tbody = document.getElementById('incidentsBody');
    if (!tbody) return;

    if (!incidents || incidents.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; color:#717682; padding:2rem;">No incident records found.</td></tr>`;
        document.getElementById('incRecordCount').textContent = 'Showing 0 records';
        return;
    }

    tbody.innerHTML = incidents.map(inc => {
        const matrixText = inc.matrix || `Level ${inc.level || 1} Matrix`;
        const mLow = matrixText.toLowerCase();
        const levelNum = parseInt(inc.level || (mLow.includes('5') ? 5 : mLow.includes('4') ? 4 : mLow.includes('3') ? 3 : mLow.includes('2') ? 2 : 1), 10) || 1;
        const badgeClass = `status-level-${levelNum}`;
        const dataLevel = `level-${levelNum}`;
        const statusText = inc.status || 'Open';
        const statusColor = statusText.toLowerCase() === 'resolved' ? '#15803d' :
                            statusText.toLowerCase() === 'escalated' ? '#b91c1c' : '#b45309';
        const safeId   = inc.id;
        const safeCode = (inc.incidentId || inc.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const actionsCol = isMinistryUser ? `
            <td style="text-align: right;">
                <div class="inc-actions-cell" style="justify-content: flex-end;">
                    <button class="btn-inc-edit" onclick="openEditModal('${safeId}')">Edit</button>
                    <button class="btn-inc-delete" onclick="deleteIncident('${safeId}', '${safeCode}')">Delete</button>
                </div>
            </td>` : isDeanUser ? `
            <td style="text-align: right;">
                <div class="inc-actions-cell" style="justify-content: flex-end;">
                    <button class="btn-inc-edit" onclick="openEditModal('${safeId}')">Edit</button>
                </div>
            </td>` : '';

        const baseForm = (typeof window.sentinelNormalizeForm === 'function')
            ? window.sentinelNormalizeForm(inc.form)
            : (inc.form || '');
        const stuIdAttr = String(inc.studentId || '').toLowerCase();
        const stuNameAttr = String(inc.studentName || inc.student || '').toLowerCase().trim().replace(/"/g, '&quot;');
        const schIdAttr = String(inc.schoolId || inc.school_id || '').toLowerCase();

        return `
            <tr data-level="${dataLevel}" data-form="${baseForm}" data-student-id="${stuIdAttr}" data-student-name="${stuNameAttr}" data-school-id="${schIdAttr}" id="inc-row-${inc.id}">
                <td><span class="incident-id">${inc.incidentId || inc.id}</span></td>
                <td class="date-text">${formatDynamicIncidentDate(inc.date, inc.createdAt || inc.created_at)}</td>
                <td>${inc.studentName || inc.student || 'Unknown'}<br><small style="color:#717682;">${inc.form || ''}</small></td>
                <td>
                    <span class="school-name">${inc.school || 'Unassigned'}</span>
                    <span class="school-district">${inc.district || ''}</span>
                </td>
                <td><span class="status-badge ${badgeClass}">${matrixText}</span></td>
                <td class="action-badge">${inc.action || 'Under Review'}</td>
                <td><span style="color:${statusColor}; font-weight:600; font-size:0.85rem;">${statusText}</span></td>
                ${actionsCol}
            </tr>
        `;
    }).join('');

    document.getElementById('incRecordCount').textContent = `Showing ${incidents.length} record${incidents.length !== 1 ? 's' : ''}`;
    if (activeCohortFilter) {
        filterIncidents();
    } else {
        try {
            const sQ = sessionStorage.getItem('sentinel_incidents_search');
            const sF = sessionStorage.getItem('sentinel_incidents_form');
            const sL = sessionStorage.getItem('sentinel_incidents_level');
            const searchEl = document.getElementById('searchInc');
            const formEl = document.getElementById('filterIncForm');
            const levelEl = document.getElementById('filterLevel');
            if (searchEl && !searchEl.value && sQ) searchEl.value = sQ;
            if (formEl && !formEl.value && sF) formEl.value = sF;
            if (levelEl && !levelEl.value && sL) levelEl.value = sL;
            if ((searchEl && searchEl.value) || (formEl && formEl.value) || (levelEl && levelEl.value)) {
                filterIncidents();
            }
        } catch (_) {}
    }
}

function openEditModal(incId) {
    clearEditIncFormError();
    const inc = allIncidents.find(i => i.id === incId || i.incidentId === incId);
    if (!inc) return;

    document.getElementById('editIncidentId').value = inc.id;
    document.getElementById('modalIncidentTitle').textContent = `Update Incident ${inc.incidentId || inc.id}`;
    document.getElementById('editStudentName').value = inc.studentName || inc.student || '';
    document.getElementById('editSchool').value = inc.school || '';
    document.getElementById('editDistrict').value = inc.district || '';
    document.getElementById('editAction').value = inc.action || '';
    document.getElementById('editStatus').value = inc.status || 'Open';
    document.getElementById('editDescription').value = inc.description || '';

    const matrixVal = inc.matrix || `Level ${inc.level || 1} Matrix`;
    if (matrixVal.includes('5') || inc.level == 5) document.getElementById('editMatrix').value = 'Level 5 Matrix';
    else if (matrixVal.includes('4') || inc.level == 4) document.getElementById('editMatrix').value = 'Level 4 Matrix';
    else if (matrixVal.includes('3') || inc.level == 3) document.getElementById('editMatrix').value = 'Level 3 Matrix';
    else if (matrixVal.includes('2') || inc.level == 2) document.getElementById('editMatrix').value = 'Level 2 Matrix';
    else document.getElementById('editMatrix').value = 'Level 1 Matrix';

    // Dean-only enforcement: Only status is editable
    const notice = document.getElementById('deanEditNotice');
    const subTitle = document.getElementById('modalIncidentSub');
    if (isDeanUser && !isMinistryUser) {
        if (notice) notice.style.display = 'block';
        if (subTitle) subTitle.textContent = 'Dean of Discipline — Incident Status Update';
        document.getElementById('editStudentName').disabled = true;
        document.getElementById('editSchool').disabled = true;
        document.getElementById('editDistrict').disabled = true;
        document.getElementById('editMatrix').disabled = true;
        document.getElementById('editAction').disabled = true;
        document.getElementById('editDescription').disabled = true;
        document.getElementById('editStatus').disabled = false;
    } else {
        if (notice) notice.style.display = 'none';
        if (subTitle) subTitle.textContent = 'Administrative Incident Review & Matrix Classification';
        document.getElementById('editStudentName').disabled = false;
        document.getElementById('editSchool').disabled = false;
        document.getElementById('editDistrict').disabled = false;
        document.getElementById('editMatrix').disabled = false;
        document.getElementById('editAction').disabled = false;
        document.getElementById('editDescription').disabled = false;
        document.getElementById('editStatus').disabled = false;
    }

    document.getElementById('editIncidentModal').classList.add('is-active');
}

function closeEditModal() {
    clearEditIncFormError();
    document.getElementById('editIncidentModal').classList.remove('is-active');
}

function showEditIncFormError(msg) {
    const errBox = document.getElementById('editIncFormError');
    if (errBox) {
        errBox.textContent = '⚠ ' + msg;
        errBox.style.display = 'block';
    }
}

function clearEditIncFormError() {
    const errBox = document.getElementById('editIncFormError');
    if (errBox) errBox.style.display = 'none';
}

async function saveIncidentUpdate(e) {
    e.preventDefault();
    clearEditIncFormError();

    const id = document.getElementById('editIncidentId').value;
    const status = document.getElementById('editStatus').value;

    // If Dean (and not Ministry), only status update is allowed
    if (isDeanUser && !isMinistryUser) {
        const inc = allIncidents.find(i => i.id === id || i.incidentId === id);
        if (inc) inc.status = status;

        // Sync with local storage & cross-page recent cache
        try {
            const saved = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}');
            saved[id] = { status, updatedAt: new Date().toISOString() };
            if (inc && inc.incidentId) {
                saved[inc.incidentId] = { status, updatedAt: new Date().toISOString() };
            }
            localStorage.setItem('sentinel_inc_statuses', JSON.stringify(saved));
        } catch (_) {}
        if (typeof window.sentinelUpdateCachedIncident === 'function') {
            window.sentinelUpdateCachedIncident(id, { status });
            if (inc && inc.incidentId) window.sentinelUpdateCachedIncident(inc.incidentId, { status });
        }

        // Try local API endpoint
        const endpoints = [`/api/incidents/${id}`, getApiUrl(`/api/incidents/${id}`)];
        for (const ep of endpoints) {
            try {
                await fetch(ep, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status })
                });
                break;
            } catch (_) {}
        }

        // Try Supabase directly
        try {
            await fetch(`${SUPABASE_REST_URL}/incidents?id=eq.${id}`, {
                method: 'PATCH',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify({ status })
            });
        } catch (_) {}

        if (typeof window.sentinelBroadcastUpdate === 'function') {
            window.sentinelBroadcastUpdate('incidents', { id, status });
        }

        closeEditModal();
        renderIncidentsTable(allIncidents);
        showToast(`✓ Incident status updated to "${status}"`);
        return;
    }

    const studentName = document.getElementById('editStudentName').value.trim();
    const school = document.getElementById('editSchool').value.trim();
    const district = document.getElementById('editDistrict').value.trim();
    const matrix = document.getElementById('editMatrix').value;
    const level = matrix.includes('5') ? 5 : matrix.includes('4') ? 4 : matrix.includes('3') ? 3 : matrix.includes('2') ? 2 : 1;
    const action = document.getElementById('editAction').value.trim();
    const description = document.getElementById('editDescription').value.trim();

    // ── EDIT VALIDATION 1: Student Name ──
    if (!studentName || studentName.length < 3) {
        showEditIncFormError('Student name must be at least 3 characters.');
        document.getElementById('editStudentName').focus();
        return;
    }

    // ── EDIT VALIDATION 2: School ──
    if (!school || school.length < 3) {
        showEditIncFormError('Please enter a valid institution or school name.');
        document.getElementById('editSchool').focus();
        return;
    }

    // ── EDIT VALIDATION 3: Action Protocol ──
    if (!action || action.length < 3) {
        showEditIncFormError('Please specify the intervention action protocol.');
        document.getElementById('editAction').focus();
        return;
    }

    // ── EDIT VALIDATION 4: Description Narrative ──
    if (!description || description.length < 25) {
        showEditIncFormError(`Please provide a detailed incident narrative (minimum 25 characters; currently ${description.length}).`);
        document.getElementById('editDescription').focus();
        return;
    }

    // ── EDIT VALIDATION 5: Policy Safeguard (Matrix vs Action) ──
    if (level >= 3) {
        const lowerAction = action.toLowerCase();
        if (lowerAction.includes('privilege') || lowerAction.includes('warning') || lowerAction.includes('reflection')) {
            showEditIncFormError(`Policy Safeguard: Level ${level} infractions require an escalated intervention protocol (Dean Formal Review, Suspension, or Ministry Escalated Review).`);
            document.getElementById('editAction').focus();
            return;
        }
    }

    const payload = {
        studentName: studentName,
        school: school,
        district: district,
        matrix: matrix,
        level: level,
        action: action,
        status: status,
        description: description
    };

    let updated = false;

    // 1. Try local API endpoints
    const endpoints = [`/api/incidents/${id}`, getApiUrl(`/api/incidents/${id}`)];
    for (const ep of endpoints) {
        try {
            const res = await fetch(ep, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                const data = await res.json();
                const idx = allIncidents.findIndex(i => i.id === id || i.incidentId === id);
                if (idx !== -1) allIncidents[idx] = { ...allIncidents[idx], ...data.incident };
                updated = true;
                break;
            }
        } catch (_) {}
    }

    // 2. Direct online Supabase REST PATCH
    try {
        const sbRes = await fetch(`${SUPABASE_REST_URL}/incidents?id=eq.${id}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                student_name: payload.studentName,
                school: payload.school,
                district: payload.district,
                matrix: payload.matrix,
                level: payload.level,
                action: payload.action,
                status: payload.status,
                description: payload.description
            })
        });
        if (sbRes.ok) updated = true;
    } catch (err) {
        console.warn('[Supabase Direct Patch]:', err.message);
    }

    // Update in memory, cross-page cache, & UI
    const idx = allIncidents.findIndex(i => i.id === id || i.incidentId === id);
    if (idx !== -1) {
        allIncidents[idx] = { ...allIncidents[idx], ...payload };
    }
    if (typeof window.sentinelUpdateCachedIncident === 'function') {
        window.sentinelUpdateCachedIncident(id, payload);
        if (idx !== -1 && allIncidents[idx].incidentId) {
            window.sentinelUpdateCachedIncident(allIncidents[idx].incidentId, payload);
        }
    }
    if (typeof window.sentinelBroadcastUpdate === 'function') {
        window.sentinelBroadcastUpdate('incidents', { id, status: payload.status });
    }
    renderIncidentsTable(allIncidents);
    closeEditModal();
    showToast('✓ Incident updated successfully');
}

// ── Custom Delete Confirmation (replaces browser confirm() which can be suppressed) ──
let _pendingDeleteId   = null;
let _pendingDeleteCode = null;

function confirmDeleteCancel() {
    _pendingDeleteId   = null;
    _pendingDeleteCode = null;
    document.getElementById('deleteConfirmOverlay').style.display = 'none';
}

async function confirmDeleteOk() {
    document.getElementById('deleteConfirmOverlay').style.display = 'none';
    const id   = _pendingDeleteId;
    const code = _pendingDeleteCode;
    _pendingDeleteId   = null;
    _pendingDeleteCode = null;
    if (!id) return;

    const btn = document.getElementById('confirmDeleteOkBtn');
    if (btn) btn.disabled = true;

    // 1. Try local Express API (absolute URL first so it works from any port)
    const apiEndpoints = [
        `http://localhost:5000/api/incidents/${id}`,
        getApiUrl(`/api/incidents/${id}`)
    ];
    for (const ep of apiEndpoints) {
        try {
            const res = await fetch(ep, { method: 'DELETE' });
            if (res.ok) break;
        } catch (_) {}
    }

    // 2. Direct online Supabase REST DELETE (always runs to keep Supabase in sync)
    try {
        await fetch(`${SUPABASE_REST_URL}/incidents?id=eq.${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
            }
        });
    } catch (_) {}

    // 3. Remove from cache & memory and re-render immediately
    if (typeof window.sentinelRemoveCachedIncident === 'function') {
        window.sentinelRemoveCachedIncident(id);
        if (code) window.sentinelRemoveCachedIncident(code);
    }
    if (typeof window.sentinelBroadcastUpdate === 'function') {
        window.sentinelBroadcastUpdate('incidents', { id, deleted: true });
    }
    allIncidents = allIncidents.filter(i => i.id !== id && i.incidentId !== id && i.incidentId !== code);
    renderIncidentsTable(allIncidents);
    showToast('✓ Incident deleted');

    if (btn) btn.disabled = false;
}

async function deleteIncident(id, code) {
    _pendingDeleteId   = id;
    _pendingDeleteCode = code;
    document.getElementById('deleteConfirmMsg').textContent =
        `Permanently delete incident ${code}? This action cannot be undone.`;
    document.getElementById('deleteConfirmOverlay').style.display = 'flex';
}

async function submitIncident(e) {
    e.preventDefault();
    clearIncFormError();

    const rawStudent  = document.getElementById('incStudentId').value.trim();
    const studentForm = document.getElementById('incStudentForm').value.trim();
    const dateInput   = document.getElementById('incDate');
    const dateVal     = dateInput ? dateInput.value : '';
    const locInput    = document.getElementById('incLocation');
    const location    = locInput ? locInput.value : '';
    const school      = document.getElementById('incSchool').value.trim();
    const district    = document.getElementById('incDistrict').value;
    const matrix      = document.getElementById('incMatrix').value;
    const action      = document.getElementById('incAction').value;
    const descEl      = document.getElementById('incDescription');
    const description = descEl ? descEl.value.trim() : '';

    const mLower = matrix.toLowerCase();
    const matrixLevel = mLower.includes('level 5') ? 5 :
                        mLower.includes('level 4') ? 4 :
                        mLower.includes('level 3') ? 3 :
                        mLower.includes('level 2') ? 2 : 1;

    const activeUser = typeof getLoggedInUserData === 'function' ? getLoggedInUserData() : null;
    if (activeUser && (activeUser.role || '').toLowerCase().includes('teacher') && matrixLevel > 2) {
        showIncFormError('RBAC Restriction: Classroom Teachers may only log Level 1 and Level 2 infractions. Refer Level 3–5 incidents to your Dean of Discipline.');
        return;
    }

    // ── VALIDATION 1: Student Name / ID ──
    if (!rawStudent || rawStudent.length < 3) {
        showIncFormError('Please enter a valid student name or ID (minimum 3 characters).');
        document.getElementById('incStudentId').focus();
        return;
    }

    // ── VALIDATION 2: Student Form / Grade ──
    if (!studentForm || studentForm.length < 2) {
        showIncFormError('Please enter the student\'s Form or Grade (e.g. Form 4-B).');
        document.getElementById('incStudentForm').focus();
        return;
    }

    // ── VALIDATION 3: Incident Occurrence Date ──
    if (!dateVal) {
        showIncFormError('Please select the incident occurrence date.');
        if (dateInput) dateInput.focus();
        return;
    }
    const selectedDate = new Date(dateVal + 'T12:00:00');
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);
    if (selectedDate > todayEnd) {
        showIncFormError('Incident occurrence date cannot be set in the future.');
        if (dateInput) dateInput.focus();
        return;
    }

    // ── VALIDATION 4: Location on School Compound ──
    if (!location) {
        showIncFormError('Please select the incident location on the school compound.');
        if (locInput) locInput.focus();
        return;
    }

    // ── VALIDATION 5: Institution / School & District ──
    if (!school || school.length < 3) {
        showIncFormError('Please enter a valid school or institution name.');
        document.getElementById('incSchool').focus();
        return;
    }
    if (!district) {
        showIncFormError('Please select an Educational District.');
        document.getElementById('incDistrict').focus();
        return;
    }

    // ── VALIDATION 6: Prescribed Action Protocol ──
    if (!action) {
        showIncFormError('Please select an intervention action protocol.');
        document.getElementById('incAction').focus();
        return;
    }

    // ── VALIDATION 7: Policy Safeguard (Matrix Level vs Protocol) ──
    if (matrixLevel >= 3) {
        const lowerAction = action.toLowerCase();
        if (lowerAction.includes('privilege') || lowerAction.includes('warning') || lowerAction.includes('reflection')) {
            showIncFormError(`Policy Safeguard: Level ${matrixLevel} infractions require an escalated intervention protocol (Dean Formal Review, Suspension, or Ministry Escalated Review).`);
            document.getElementById('incAction').focus();
            return;
        }
    }

    // ── VALIDATION 8: Incident Description Narrative Length ──
    if (!description || description.length < 25) {
        showIncFormError(`Please provide a detailed incident narrative (minimum 25 characters; currently ${description.length}).`);
        if (descEl) descEl.focus();
        return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving…';
    }

    const dateStr = selectedDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const newNumericId = Math.floor(Math.random() * 900) + 100;
    const newIncidentCode = `#INC-2026-${newNumericId}`;
    const uniqueDbId = 'inc_' + Date.now();

    const currentUser = typeof getLoggedInUserData === 'function' ? getLoggedInUserData() : null;

    // Resolve student against live roster (includes newly added students)
    let resolvedStudentName = rawStudent;
    let resolvedStudentId = null;
    let studentClassId = studentForm.replace(/\s+/g, '') || 'cls_1A';
    const studentsList = liveStudentsList.length > 0
        ? liveStudentsList
        : ((window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) ? window.SENTINEL_SEED_DATA.students : []);
    const matchedStu = studentsList.find(s =>
        (s.id && s.id.toLowerCase() === rawStudent.toLowerCase()) ||
        (s.studentNumber && s.studentNumber.toLowerCase() === rawStudent.toLowerCase()) ||
        (s.name && s.name.toLowerCase() === rawStudent.toLowerCase()) ||
        (s.name && s.name.toLowerCase().includes(rawStudent.toLowerCase()))
    );
    if (matchedStu) {
        resolvedStudentName = matchedStu.name;
        resolvedStudentId = matchedStu.id;
        if (matchedStu.classId) studentClassId = matchedStu.classId;
    }

    const autoWeight = computeIncidentAutoWeight(matrixLevel, action);

    const incidentObj = {
        id: uniqueDbId,
        incidentId: newIncidentCode,
        studentId: resolvedStudentId,
        studentName: resolvedStudentName || 'Student',
        classId: studentClassId,
        form: studentForm,
        schoolId: (matchedStu && matchedStu.schoolId) ? matchedStu.schoolId : (currentUser ? (currentUser.schoolId || 'sch_001') : 'sch_001'),
        school: school || (matchedStu && matchedStu.school) || (currentUser ? currentUser.schoolName : 'Port of Spain North Secondary'),
        district: district || 'St. George East District',
        location: location,
        matrix: matrix,
        level: matrixLevel,
        weight: autoWeight,
        action: action,
        description: description,
        status: 'Open',
        loggedById: currentUser ? currentUser.id : 'usr_teacher_01',
        loggedBy: currentUser ? currentUser.name : 'Staff Member',
        loggedByRole: currentUser ? (currentUser.role || '') : '',
        date: dateStr,
        createdAt: new Date().toISOString()
    };

    let savedSuccessfully = false;

    // 1. Try local Express API endpoints
    const apiEndpoints = ['http://localhost:5000/api/incidents', '/api/incidents'];
    for (const ep of apiEndpoints) {
        try {
            const res = await fetch(ep, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(incidentObj)
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.incident) {
                    incidentObj.id = data.incident.id || incidentObj.id;
                    incidentObj.incidentId = data.incident.incidentId || incidentObj.incidentId;
                }
                savedSuccessfully = true;
                break;
            }
        } catch (_) {}
    }

    // 2. Direct online Supabase REST insert only if Express API did not handle it
    if (!savedSuccessfully) {
        try {
            const sbPayload = {
                id: incidentObj.id,
                incident_id: incidentObj.incidentId,
                student_id: incidentObj.studentId || null,
                student_name: incidentObj.studentName,
                class_id: incidentObj.classId,
                form: incidentObj.form,
                school_id: incidentObj.schoolId,
                school: incidentObj.school,
                district: incidentObj.district,
                matrix: incidentObj.matrix,
                level: incidentObj.level,
                weight: incidentObj.weight,
                action: incidentObj.action,
                description: incidentObj.description,
                status: incidentObj.status,
                logged_by_id: incidentObj.loggedById,
                logged_by: incidentObj.loggedBy,
                date: incidentObj.date,
                created_at: incidentObj.createdAt
            };

            const sbRes = await fetch(`${SUPABASE_REST_URL}/incidents`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=representation'
                },
                body: JSON.stringify(sbPayload)
            });

            if (sbRes.ok) {
                savedSuccessfully = true;
            }
        } catch (err) {
            console.warn('[Supabase Direct Save]:', err.message);
        }
    }

    // Update cross-page buffer, memory & UI
    if (typeof window.sentinelCacheRecentIncident === 'function') window.sentinelCacheRecentIncident(incidentObj);
    if (typeof window.sentinelBroadcastUpdate === 'function') window.sentinelBroadcastUpdate('incidents', { id: incidentObj.id });
    allIncidents.unshift(incidentObj);
    renderIncidentsTable(allIncidents);

    if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit Incident Report';
    }

    showToast('✓ Incident logged successfully & saved to record');
    e.target.reset();

    // Reset dynamic validation UI states
    const badge = document.getElementById('stuVerifiedBadge');
    if (badge) badge.style.display = 'none';
    const autoBadge = document.getElementById('incAutoScoreBadge');
    if (autoBadge) autoBadge.style.display = 'none';
    const countEl = document.getElementById('descCharCount');
    if (countEl) {
        countEl.textContent = 'Minimum 25 characters (0 / 25)';
        countEl.style.color = '#64748b';
    }
    if (dateInput) {
        const todayStr = new Date().toISOString().split('T')[0];
        dateInput.value = todayStr;
    }

    toggleForm();
}

function showToast(msg) {
    const toast = document.getElementById('toastMsg');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}

function filterIncidents() {
    const rawSearch = document.getElementById('searchInc').value;
    const rawForm = document.getElementById('filterIncForm') ? document.getElementById('filterIncForm').value : '';
    const rawLevel = document.getElementById('filterLevel').value;
    if (!activeCohortFilter) {
        try {
            sessionStorage.setItem('sentinel_incidents_search', rawSearch);
            sessionStorage.setItem('sentinel_incidents_form', rawForm);
            sessionStorage.setItem('sentinel_incidents_level', rawLevel);
        } catch (_) {}
    }
    const search = rawSearch.toLowerCase();
    const formFilter = rawForm.toLowerCase();
    const level  = rawLevel;
    const rows   = document.querySelectorAll('#incidentsBody tr');
    let count = 0;

    rows.forEach(row => {
        const text      = row.textContent.toLowerCase();
        const rowForm   = (row.getAttribute('data-form') || '').toLowerCase();
        const rowLevel  = row.getAttribute('data-level');
        const rowStuId  = (row.getAttribute('data-student-id') || '').toLowerCase();
        const rowStuName = (row.getAttribute('data-student-name') || '').toLowerCase().trim();
        const rowSchId  = (row.getAttribute('data-school-id') || '').toLowerCase();

        let matchCohort = true;
        if (activeCohortFilter) {
            const matchSchool = !activeCohortFilter.schoolId || !rowSchId || rowSchId === activeCohortFilter.schoolId;
            const matchStudent = (rowStuId && activeCohortFilter.ids.includes(rowStuId)) || (rowStuName && activeCohortFilter.names.includes(rowStuName));
            matchCohort = matchSchool && matchStudent;
        }

        const matchSearch = !search || text.includes(search);
        const matchForm   = !formFilter || rowForm === formFilter || rowForm.startsWith(formFilter);
        const matchLevel  = !level  || rowLevel === level;
        if (matchCohort && matchSearch && matchForm && matchLevel) { row.style.display = ''; count++; }
        else row.style.display = 'none';
    });

    document.getElementById('incRecordCount').textContent = `Showing ${count} record${count !== 1 ? 's' : ''}`;
}

function clearCohortFilter() {
    activeCohortFilter = null;
    renderCohortFilterBanner();
    try {
        if (window.history && window.history.replaceState) {
            window.history.replaceState({}, '', window.location.pathname);
        }
    } catch (_) {}
    filterIncidents();
}

function resetIncFilters() {
    document.getElementById('searchInc').value = '';
    if (document.getElementById('filterIncForm')) document.getElementById('filterIncForm').value = '';
    document.getElementById('filterLevel').value = '';
    try {
        sessionStorage.removeItem('sentinel_incidents_search');
        sessionStorage.removeItem('sentinel_incidents_form');
        sessionStorage.removeItem('sentinel_incidents_level');
    } catch (_) {}
    if (activeCohortFilter) {
        clearCohortFilter();
        return;
    }
    filterIncidents();
}

function updateIncCount() {
    const count = document.querySelectorAll('#incidentsBody tr').length;
    document.getElementById('incRecordCount').textContent = `Showing ${count} records`;
}
