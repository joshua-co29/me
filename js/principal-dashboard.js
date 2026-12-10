// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Principal Dashboard Controller (js/principal-dashboard.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

let currentUser = null;
let allIncidents = [];
let allStaff = [];
let allClasses = [];
let allStudents = [];
let activeFilter = 'all';

let chartTotal = null;
let chartLevels = null;

document.addEventListener('DOMContentLoaded', async () => {
    currentUser = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    if (!currentUser) {
        window.location.href = 'login.html';
        return;
    }

    const role = (currentUser.role || '').toLowerCase();
    if (!role.includes('principal')) {
        if (typeof redirectByRole === 'function') redirectByRole(currentUser);
        else window.location.href = 'dashboard.html';
        return;
    }

    // Resolve Principal's school
    if (!currentUser.schoolId && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools)) {
        const found = window.SENTINEL_SEED_DATA.schools.find(s => s.principal === currentUser.id);
        if (found) currentUser.schoolId = found.id;
    }
    if (!currentUser.schoolId) currentUser.schoolId = 'sch_001';

    if (!currentUser.schoolName && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools)) {
        const found = window.SENTINEL_SEED_DATA.schools.find(s => s.id === currentUser.schoolId);
        if (found) currentUser.schoolName = found.name;
    }
    if (!currentUser.schoolName) currentUser.schoolName = 'Port of Spain North Secondary';

    // Populate Hero banner with Principal details
    const greetingEl = document.getElementById('heroGreeting');
    if (greetingEl) greetingEl.textContent = `Welcome back, ${currentUser.name || 'Principal'}!`;

    const schoolBadge = document.getElementById('heroSchoolBadgeText');
    if (schoolBadge) schoolBadge.textContent = currentUser.schoolName;

    const bigTitle = document.getElementById('heroBigTitle');
    if (bigTitle) {
        bigTitle.innerHTML = `${currentUser.schoolName}<br>Administrative &amp; Triage Monitoring`;
    }

    // Load school data
    await loadSchoolDashboardData();

    // Hash scroll handler
    if (window.location.hash) {
        const target = document.querySelector(window.location.hash);
        if (target) {
            setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
        }
    }

    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(loadSchoolDashboardData, { intervalMs: 8000 });
    }
});

async function loadSchoolDashboardData() {
    const schId = currentUser.schoolId;
    const schName = currentUser.schoolName || '';

    // 1. Initial synchronous populate from seed data (only on initial empty load)
    const isInitialLoad = (allIncidents.length === 0 && allStudents.length === 0);
    if (isInitialLoad && window.SENTINEL_SEED_DATA) {
        if (Array.isArray(window.SENTINEL_SEED_DATA.incidents)) {
            allIncidents = window.SENTINEL_SEED_DATA.incidents.filter(i =>
                (i.schoolId || i.school_id) === schId ||
                (schName && (i.school || '').toLowerCase().includes(schName.toLowerCase()))
            );
        }
        if (Array.isArray(window.SENTINEL_SEED_DATA.students)) {
            allStudents = window.SENTINEL_SEED_DATA.students.filter(s =>
                (s.schoolId || s.school_id) === schId ||
                (schName && (s.school || '').toLowerCase().includes(schName.toLowerCase()))
            );
        }
        if (Array.isArray(window.SENTINEL_SEED_DATA.users)) {
            allStaff = window.SENTINEL_SEED_DATA.users.filter(u =>
                (u.schoolId || u.school_id) === schId ||
                (schName && (u.schoolName || '').toLowerCase().includes(schName.toLowerCase()))
            );
        }
        if (Array.isArray(window.SENTINEL_SEED_DATA.classes)) {
            allClasses = window.SENTINEL_SEED_DATA.classes.filter(c =>
                (c.schoolId || c.school_id) === schId
            );
        }
        // Merge any custom users from localStorage for this school
        if (typeof getCustomUsers === 'function') {
            const customUsers = getCustomUsers();
            customUsers.forEach(cu => {
                if ((cu.schoolId === schId || cu.school_id === schId) && !allStaff.some(s => s.id === cu.id)) {
                    allStaff.unshift(cu);
                }
            });
        }
        renderDashboardOverview();
    }

    // 2. Sync live data from Express API (bypass HTTP cache) + cross-page buffers
    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        const [incRes, stuRes, stfRes, clsRes] = await Promise.all([
            fetch(`${apiBase}/api/incidents/by-school/${schId}`, { cache: 'no-store' }).catch(() => null),
            fetch(`${apiBase}/api/students/by-school/${schId}`, { cache: 'no-store' }).catch(() => null),
            fetch(`${apiBase}/api/staff/by-school/${schId}`, { cache: 'no-store' }).catch(() => null),
            fetch(`${apiBase}/api/classes/by-school/${schId}`, { cache: 'no-store' }).catch(() => null)
        ]);

        if (incRes && incRes.ok) {
            const data = await incRes.json();
            if (Array.isArray(data) && data.length > 0) allIncidents = data;
        }
        if (stuRes && stuRes.ok) {
            const data = await stuRes.json();
            if (Array.isArray(data) && data.length > 0) allStudents = data;
        }
        if (typeof window.sentinelFetchLiveStudents === 'function') {
            const liveStu = await window.sentinelFetchLiveStudents(schId);
            if (Array.isArray(liveStu) && liveStu.length > 0) allStudents = liveStu;
        }
        if (stfRes && stfRes.ok) {
            const data = await stfRes.json();
            if (Array.isArray(data) && data.length > 0) allStaff = data;
        }
        if (clsRes && clsRes.ok) {
            const data = await clsRes.json();
            if (Array.isArray(data) && data.length > 0) allClasses = data;
        }
    } catch (_) {}

    // Merge recent cross-page incidents for this school and sort newest-first
    if (typeof window.sentinelGetRecentIncidents === 'function') {
        const recent = window.sentinelGetRecentIncidents().filter(i =>
            (!i.schoolId || i.schoolId === schId) ||
            (schName && (i.school || '').toLowerCase().includes(schName.toLowerCase()))
        );
        recent.forEach(r => {
            if (!allIncidents.some(i => i.id === r.id || i.incidentId === r.incidentId)) allIncidents.unshift(r);
        });
    }
    if (typeof window.sentinelApplyIncidentStatuses === 'function') {
        allIncidents = window.sentinelApplyIncidentStatuses(allIncidents);
    }
    if (typeof window.sentinelSortIncidentsNewest === 'function') {
        allIncidents = window.sentinelSortIncidentsNewest(allIncidents);
    }

    await Promise.all([
        loadPrincipalClusterAlerts(schId),
        loadPrincipalResolutionEffectiveness(schId)
    ]);

    const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('principal_page', {
        s: allStudents.map(x => `${x.id}|${x.classId}|${x.attendance}|${x.triageLevel}|${x.incidentCount}`),
        i: allIncidents.map(x => `${x.id}|${x.status}|${x.matrix}|${x.weight}`),
        u: allStaff.length,
        c: allClasses.length
    });
    if (!changed) return;

    renderDashboardOverview();
}

let activePrincipalClusterAlerts = [];
function escHtml(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escAttr(v) {
    return escHtml(String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

async function loadPrincipalClusterAlerts(schId) {
    const wrap = document.getElementById('principalClusterAlertWrap');
    if (!wrap) return;
    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        const res = await fetch(`${apiBase}/api/alerts/clusters?schoolId=${encodeURIComponent(schId)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const alerts = (data && Array.isArray(data.alerts)) ? data.alerts : [];
        activePrincipalClusterAlerts = alerts;
        if (alerts.length === 0) {
            wrap.innerHTML = '';
            return;
        }
        wrap.innerHTML = `<div style="display:flex; flex-direction:column; gap:0.75rem;">${alerts.map(a => {
            const isCrit = a.severity === 'CRITICAL';
            const cardCls = isCrit ? 'cluster-alert-card is-critical' : 'cluster-alert-card';
            const tagCls = isCrit ? 'cluster-severity-tag is-critical' : 'cluster-severity-tag';
            const chips = (a.students || []).slice(0, 6).map(s => `<span class="cluster-stu-chip">${escHtml(s)}</span>`).join('');
            const extra = (a.students && a.students.length > 6) ? `<span class="cluster-stu-chip">+${a.students.length - 6} more</span>` : '';
            return `<div class="${cardCls}">
                <div style="flex:1; min-width:260px;">
                    <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap; margin-bottom:0.35rem;">
                        <span class="${tagCls}">${escHtml(a.severity)} COHORT ALERT</span>
                        <span class="cluster-title">${escHtml(a.form)} &mdash; ${a.studentCount} students (${a.incidentCount} flagged cases)</span>
                        <span class="cluster-type-kicker">${escHtml(a.alertType)}</span>
                    </div>
                    <div class="cluster-meta">${chips}${extra}</div>
                    <div class="cluster-rec"><strong style="color:#111111;">Recommended:</strong> ${escHtml(a.recommendedAction)}</div>
                </div>
                <button type="button" class="btn-inspect-cohort" onclick="openCohortInspectModal('${escAttr(a.id)}')">Inspect Incidents &rarr;</button>
            </div>`;
        }).join('')}</div>`;
    } catch (_) {}
}

function closeCohortInspectModal() {
    const modal = document.getElementById('cohortInspectModal');
    if (modal) modal.classList.remove('is-active');
}

function openCohortInspectModal(alertId) {
    const alertObj = activePrincipalClusterAlerts.find(x => x.id === alertId);
    if (!alertObj) return;

    const kickerEl = document.getElementById('cohortInspectKicker');
    const titleEl = document.getElementById('cohortInspectTitle');
    const subEl = document.getElementById('cohortInspectSub');
    const bodyEl = document.getElementById('cohortInspectBody');
    const linkEl = document.getElementById('cohortInspectFullLogLink');

    if (kickerEl) kickerEl.textContent = `${alertObj.severity || 'HIGH'} COHORT ALERT · ${alertObj.alertType || 'SCHOOL COHORT'}`;
    if (titleEl) titleEl.textContent = `${alertObj.school || (currentUser ? currentUser.schoolName : '')} — ${alertObj.form}`;
    if (subEl) subEl.textContent = `Showing only the ${alertObj.studentCount} students in this cohort report and their associated incidents.`;

    const baseRecords = (Array.isArray(alertObj.studentRecords) && alertObj.studentRecords.length > 0)
        ? alertObj.studentRecords
        : (alertObj.students || []).map(name => ({ name, form: alertObj.form, studentId: null, studentNumber: null, triageLevel: 0, recordedIncidentCount: 0, incidents: [] }));

    let totalLoggedMatched = 0;
    const enrichedStudents = baseRecords.map(stu => {
        const targetNameLow = String(stu.name || '').toLowerCase().trim();
        const targetId = stu.studentId || null;

        const clientMatches = (allIncidents || []).filter(inc => {
            if (targetId && inc.studentId && inc.studentId === targetId) return true;
            return String(inc.studentName || inc.student || '').toLowerCase().trim() === targetNameLow;
        });

        const seen = new Set();
        const merged = [...(Array.isArray(stu.incidents) ? stu.incidents : []), ...clientMatches].filter(inc => {
            if (!inc) return false;
            const k = inc.id || inc.incidentId;
            if (k && seen.has(k)) return false;
            if (k) seen.add(k);
            if (inc.id && !allIncidents.some(x => x.id === inc.id)) allIncidents.push(inc);
            return true;
        });
        const sorted = (typeof window.sentinelSortIncidentsNewest === 'function')
            ? window.sentinelSortIncidentsNewest(merged)
            : merged;
        totalLoggedMatched += sorted.length;
        return { ...stu, incidents: sorted };
    });

    if (linkEl) {
        const namesPipe = enrichedStudents.map(s => s.name).filter(Boolean).join('|');
        const idsPipe = enrichedStudents.map(s => s.studentId).filter(Boolean).join('|');
        linkEl.href = `incidents.html?cohortStudents=${encodeURIComponent(namesPipe)}&cohortIds=${encodeURIComponent(idsPipe)}&schoolId=${encodeURIComponent(alertObj.schoolId || (currentUser ? currentUser.schoolId : ''))}&cohortLabel=${encodeURIComponent(`${alertObj.school || (currentUser ? currentUser.schoolName : '')} — ${alertObj.form}`)}`;
    }

    if (bodyEl) {
        const summaryBar = `<div style="padding:0.85rem 1rem; background:#fafafa; border:1px solid rgba(0,0,0,0.08); border-left:3px solid #111111; color:#111111; font-size:0.86rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
            <span><strong>Cohort Scope:</strong> ${enrichedStudents.length} Students &bull; <strong>${totalLoggedMatched}</strong> Detailed Incident Record${totalLoggedMatched !== 1 ? 's' : ''} &bull; Max Level ${alertObj.maxLevel || 2}</span>
            <span style="color:#5e6472; font-size:0.8rem;">${escHtml(alertObj.recommendedAction || '')}</span>
        </div>`;

        const blocks = enrichedStudents.map(stu => {
            const stuMeta = [stu.form || alertObj.form, stu.studentNumber || stu.studentId].filter(Boolean).join(' · ');
            const triageBadge = stu.triageLevel > 0 ? `<span class="cluster-stu-chip">Tier ${stu.triageLevel}</span>` : '';
            const countBadge = `<span class="cluster-stu-chip">${stu.incidents.length} Logged Incident${stu.incidents.length !== 1 ? 's' : ''}</span>`;

            const rowsHtml = stu.incidents.length > 0
                ? `<div class="incident-table-wrap" style="border:none;">
                    <table class="incident-table">
                        <thead>
                            <tr>
                                <th>Incident ID</th>
                                <th>Date</th>
                                <th>Discipline Matrix</th>
                                <th>Action / Status</th>
                                <th>Description</th>
                                <th style="text-align:right;">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${stu.incidents.map(inc => {
                                const matrixText = inc.matrix || `Level ${inc.level || 1} Matrix`;
                                const mLow = matrixText.toLowerCase();
                                const lvl = parseInt(inc.level || (mLow.includes('5') ? 5 : mLow.includes('4') ? 4 : mLow.includes('3') ? 3 : mLow.includes('2') ? 2 : 1), 10) || 1;
                                const stText = inc.status || 'Open';
                                const stCol = stText.toLowerCase() === 'resolved' ? '#15803d' : stText.toLowerCase() === 'escalated' ? '#991b1b' : '#b45309';
                                const editTarget = escAttr(inc.id || inc.incidentId);
                                return `<tr>
                                    <td><strong style="color:#111111;">${escHtml(inc.incidentId || inc.id)}</strong></td>
                                    <td style="white-space:nowrap; color:#5e6472;">${escHtml(inc.date || '—')}</td>
                                    <td><span class="status-badge status-level-${Math.min(3, lvl)}">${escHtml(matrixText)}</span></td>
                                    <td>
                                        <div>${escHtml(inc.action || 'Under Review')}</div>
                                        <small style="color:${stCol}; font-weight:700;">${escHtml(stText)}</small>
                                    </td>
                                    <td style="max-width:260px; color:#4b5162;">${escHtml(inc.description || '—')}</td>
                                    <td style="text-align:right;">
                                        <button type="button" class="btn-action-edit" onclick="closeCohortInspectModal(); openEditModal('${editTarget}')">Review</button>
                                    </td>
                                </tr>`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>`
                : `<div style="padding:0.9rem 1rem; background:#ffffff; color:#4b5162; font-size:0.84rem;">
                    Flagged by Student Profile Triage Tier ${stu.triageLevel || 2} (${stu.recordedIncidentCount || 0} historical incidents on profile; no individual incident narrative logged yet).
                </div>`;

            return `<div class="cohort-student-block">
                <div class="cohort-student-head">
                    <div>
                        <strong style="color:#111111; font-size:0.96rem;">${escHtml(stu.name)}</strong>
                        <span style="font-size:0.8rem; color:#5e6472; margin-left:0.5rem;">${escHtml(stuMeta)}</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                        ${triageBadge}
                        ${countBadge}
                    </div>
                </div>
                ${rowsHtml}
            </div>`;
        }).join('');

        bodyEl.innerHTML = summaryBar + blocks;
    }

    const modal = document.getElementById('cohortInspectModal');
    if (modal) modal.classList.add('is-active');
}

async function loadPrincipalResolutionEffectiveness(schId) {
    const wrap = document.getElementById('principalResolutionWrap');
    const badge = document.getElementById('principalTopResolutionBadge');
    if (!wrap) return;
    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        const res = await fetch(`${apiBase}/api/analytics/resolution-effectiveness?schoolId=${encodeURIComponent(schId)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const methods = (data && Array.isArray(data.methods)) ? data.methods : [];
        if (badge && data.topMethod) {
            badge.textContent = `#1 Top Protocol: ${data.topMethod.name} (${data.topMethod.effectivenessScore}/100 · ${data.topMethod.nonRecidivismRate30d}% non-recidivism)`;
        }
        if (methods.length === 0) {
            wrap.innerHTML = '<div style="text-align:center; color:#717682; padding:1.5rem;">No resolved actions or clinical interventions recorded yet for this school.</div>';
            return;
        }
        wrap.innerHTML = `<table class="incident-table">
            <thead><tr>
                <th>Rank &amp; Method</th>
                <th>Category</th>
                <th>Cases</th>
                <th>Resolution Rate</th>
                <th>30d Re-Offense</th>
                <th>Avg Risk Drop</th>
                <th>Effectiveness</th>
            </tr></thead>
            <tbody>${methods.map((m, i) => {
                const col = m.effectivenessScore >= 75 ? '#111111' : m.effectivenessScore >= 50 ? '#6f58ad' : '#991b1b';
                const catStyle = m.category.includes('Clinical')
                    ? 'background:#111111; color:#ffffff;'
                    : 'background:#f5f5f5; color:#111111; border:1px solid rgba(0,0,0,0.08);';
                return `<tr>
                    <td><strong>#${i + 1} ${escHtml(m.name)}</strong></td>
                    <td><span style="display:inline-block; padding:0.2rem 0.55rem; border-radius:0; font-size:0.74rem; font-weight:700; ${catStyle}">${escHtml(m.category)}</span></td>
                    <td>${m.totalCases} <small style="color:#5e6472;">(${m.resolvedCases} resolved)</small></td>
                    <td><strong>${m.resolutionRate}%</strong></td>
                    <td><strong style="color:${m.reoffenseRate30d <= 15 ? '#111111' : '#991b1b'};">${m.reoffenseRate30d}%</strong></td>
                    <td>-${m.avgRiskDrop} pts</td>
                    <td><strong style="color:${col};">${m.effectivenessScore}/100</strong></td>
                </tr>`;
            }).join('')}</tbody>
        </table>`;
    } catch (_) {}
}

function renderDashboardOverview() {
    updateMetrics();
    renderIncidentsTable();
    renderTeacherClassTable();
    renderAnalyticsCharts();
    renderTopStudents();
}

function updateMetrics() {
    const activeStudentsCount = allStudents.length || 24;
    const teachersCount = allStaff.filter(s => (s.role || '').toLowerCase().includes('teacher')).length || allStaff.length;
    const openCount = allIncidents.filter(i => (i.status || '').toLowerCase() === 'open').length;
    const l3Count = allIncidents.filter(i => parseInt(i.level || 1) === 3 || (i.matrix && i.matrix.includes('3'))).length;

    const elActive = document.getElementById('dashActiveStudents');
    const elStaff = document.getElementById('dashStaffCount');
    const elOpen = document.getElementById('dashOpenIncidents');
    const elL3 = document.getElementById('dashPriorityL3');

    if (elActive) elActive.textContent = activeStudentsCount;
    if (elStaff) elStaff.textContent = allStaff.length || teachersCount;
    if (elOpen) elOpen.textContent = openCount;
    if (elL3) elL3.textContent = l3Count;

    // Update Hero Card Titles
    const c1 = document.getElementById('heroCard1Text');
    if (c1) c1.innerHTML = `${activeStudentsCount} Active<br>Students`;

    const c2 = document.getElementById('heroCard2Text');
    if (c2) c2.innerHTML = `${allStaff.length} Faculty<br>Members`;

    const c3 = document.getElementById('heroCard3Text');
    if (c3) c3.innerHTML = `${l3Count} High<br>Severity`;
}

function switchFilterTab(tab, btn) {
    activeFilter = tab;
    document.querySelectorAll('.tab-pill-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    renderIncidentsTable();
}

function filterDashboardIncidents() {
    try {
        const el = document.getElementById('incidentSearchInput');
        if (el) sessionStorage.setItem('sentinel_principal_search', el.value);
    } catch (_) {}
    renderIncidentsTable();
}

function renderIncidentsTable() {
    const tbody = document.getElementById('dashboardIncidentsBody');
    if (!tbody) return;

    const searchEl = document.getElementById('incidentSearchInput');
    try {
        if (searchEl && !searchEl.value) {
            const saved = sessionStorage.getItem('sentinel_principal_search');
            if (saved) searchEl.value = saved;
        }
    } catch (_) {}
    const query = (searchEl ? searchEl.value : '').toLowerCase().trim();
    const formFilter = (document.getElementById('principalFormFilter')?.value || '').toLowerCase();
    const norm = window.sentinelNormalizeForm || (f => f || '');

    let filtered = allIncidents.filter(inc => {
        const st = (inc.status || 'Open').toLowerCase();
        if (activeFilter === 'open' && st !== 'open') return false;
        if (activeFilter === 'escalated' && st !== 'escalated') return false;
        if (activeFilter === 'resolved' && st !== 'resolved') return false;
        if (formFilter && norm(inc.form).toLowerCase() !== formFilter) return false;

        if (query) {
            const student = (inc.studentName || inc.student || '').toLowerCase();
            const form = (inc.form || '').toLowerCase();
            const matrix = (inc.matrix || '').toLowerCase();
            const id = (inc.incidentId || inc.id || '').toLowerCase();
            return student.includes(query) || form.includes(query) || matrix.includes(query) || id.includes(query);
        }
        return true;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #717682; padding: 2.5rem;">No incident records matching your filters.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(inc => {
        const matrixText = inc.matrix || 'Level 1 Matrix';
        const levelNum = inc.level ? parseInt(inc.level) : (matrixText.includes('3') ? 3 : matrixText.includes('2') ? 2 : 1);
        const status = inc.status || 'Open';
        const statusClass = status.toLowerCase() === 'resolved' ? 'status-resolved' :
                            status.toLowerCase() === 'escalated' ? 'status-escalated' : 'status-open';

        const studentName = inc.studentName || inc.student || 'Unknown Student';
        const formName = inc.form || 'General';
        const incId = inc.incidentId || inc.id || 'INC-2026';
        const loggedBy = inc.loggedBy || 'Faculty Staff';

        return `
            <tr>
                <td style="font-family: monospace; font-size: 0.85rem; font-weight: 700; color: #111;">
                    ${incId}
                </td>
                <td>
                    <div class="school-name-text">${studentName}</div>
                    <div class="school-district-sub">${formName}</div>
                </td>
                <td>
                    <span class="status-badge status-level-${levelNum}">
                        Level ${levelNum}: ${matrixText.replace(/Level\s*\d+\s*(Matrix)?/i, '').trim() || 'Behavioral Infraction'}
                    </span>
                </td>
                <td>
                    <span class="status-pill ${statusClass}">${status}</span>
                </td>
                <td style="font-size: 0.84rem; color: #555;">
                    ${loggedBy}
                </td>
                <td style="text-align: right;">
                    <div class="table-actions">
                        <button type="button" class="btn-action-edit" onclick="openEditModal('${inc.id || incId}')">
                            Review / Update
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function renderTeacherClassTable() {
    const tbody = document.getElementById('teacherClassBody');
    if (!tbody) return;

    const teachers = allStaff.filter(s => (s.role || '').toLowerCase().includes('teacher'));
    if (teachers.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #717682; padding: 2rem;">No teacher allocations found.</td></tr>`;
        return;
    }

    tbody.innerHTML = teachers.map(t => {
        const subjects = Array.isArray(t.subjects) ? t.subjects.join(', ') : (t.subjects || 'General Studies');
        const tClasses = allClasses.filter(c => c.teacherId === t.id);
        let classChips = tClasses.map(c => `<span class="class-chip-sm">${c.label || c.id}</span>`).join('');
        if (!classChips && Array.isArray(t.assignedClassIds) && t.assignedClassIds.length > 0) {
            classChips = t.assignedClassIds.map(c => `<span class="class-chip-sm">${c}</span>`).join('');
        }
        if (!classChips) classChips = `<span style="color:#9ca3af; font-size:0.8rem;">None assigned</span>`;

        const incCount = allIncidents.filter(i => i.loggedById === t.id || i.loggedBy === t.name).length;

        return `
            <tr>
                <td style="font-weight: 700; color: #111111;">
                    ${t.name}
                </td>
                <td>
                    <span style="font-size: 0.78rem; font-weight: 700; color: #2563eb; text-transform: uppercase;">Teacher</span>
                </td>
                <td style="color: #4b5162; font-size: 0.85rem;">
                    ${subjects}
                </td>
                <td>
                    ${classChips}
                </td>
                <td style="text-align: right; font-weight: 700; color: #111111;">
                    ${incCount}
                </td>
            </tr>
        `;
    }).join('');
}

function renderAnalyticsCharts() {
    const total = allIncidents.length;
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, l5 = 0;
    allIncidents.forEach(i => {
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
        const totalSeries = [1, 3, 2, 4, 3, 1, Math.max(total, 2)];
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
    allIncidents.forEach(i => {
        const name = i.studentName || i.student || 'Unknown Student';
        const form = i.form || '–';
        counts[name] = counts[name] || { count: 0, form: form };
        counts[name].count++;
    });

    const top5 = Object.entries(counts).sort((a, b) => b[1].count - a[1].count).slice(0, 5);

    if (top5.length === 0) {
        container.innerHTML = `<div style="text-align: center; color: #717682; padding: 1.5rem;">No active student incidents recorded.</div>`;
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
                ${top5.map(([name, data]) => `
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

// Incident Edit / Resolution Modal
function openEditModal(incidentId) {
    const inc = allIncidents.find(i => (i.id === incidentId || i.incidentId === incidentId));
    if (!inc) return;

    document.getElementById('editIncidentId').value = inc.id || incidentId;
    document.getElementById('editStudentName').value = inc.studentName || inc.student || '';
    document.getElementById('editIncidentMatrix').value = `Level ${inc.level || 1} - ${inc.matrix || 'Behavioral Infraction'}`;
    document.getElementById('editIncidentStatus').value = inc.status || 'Open';
    document.getElementById('editIncidentAction').value = inc.action || '';
    document.getElementById('editIncidentDescription').value = inc.description || '';

    document.getElementById('editIncidentModal').classList.add('is-active');
}

function closeEditModal() {
    document.getElementById('editIncidentModal').classList.remove('is-active');
}

async function saveIncidentUpdate(e) {
    e.preventDefault();
    const id = document.getElementById('editIncidentId').value;
    const newStatus = document.getElementById('editIncidentStatus').value;
    const newAction = document.getElementById('editIncidentAction').value;
    const newDesc = document.getElementById('editIncidentDescription').value;

    const inc = allIncidents.find(i => (i.id === id || i.incidentId === id));
    if (inc) {
        inc.status = newStatus;
        inc.action = newAction;
        inc.description = newDesc;
    }

    // Sync with Express API
    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        await fetch(`${apiBase}/api/incidents/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus, action: newAction, description: newDesc })
        });
    } catch (_) {}

    // Sync with Supabase
    try {
        await fetch(`${SUPABASE_REST_URL}/incidents?id=eq.${id}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ status: newStatus, action: newAction, description: newDesc })
        });
    } catch (_) {}

    closeEditModal();
    if (typeof sentinelBroadcastUpdate === 'function') sentinelBroadcastUpdate('incidents');
    renderDashboardOverview();
}
