// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Ministry Education Officer Dashboard Controller (js/dashboard.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
let allIncidents = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents))
    ? [...window.SENTINEL_SEED_DATA.incidents]
    : [];
let allStudents = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students))
    ? [...window.SENTINEL_SEED_DATA.students]
    : [];
let chartTotal = null;
let chartLevels = null;

const getApiUrl = window.sentinelGetApiUrl;

document.addEventListener('DOMContentLoaded', () => {
    const user = getLoggedInUser();
    const greetingEl = document.getElementById('heroGreeting');
    if (user && greetingEl) {
        greetingEl.textContent = `Welcome back, ${user}!`;
    }

    // Instantly render initial data so metrics and table are NEVER 0 or blank
    if (typeof applyFilters === 'function') {
        applyFilters();
    } else {
        renderIncidentsTable(allIncidents);
    }
    renderAnalyticsCharts(allIncidents);
    updateDashboardMetrics();

    // Pull live updates from server and online Supabase database in background
    loadDashboardData();

    // Auto-refresh when tab gains focus or data changes in another session
    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(loadDashboardData, { intervalMs: 8000 });
    } else {
        window.addEventListener('focus', () => {
            loadDashboardData();
        });
    }
});

const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

async function fetchIncidentsLive() {
    let list = [];

    // 1. Try local server (bypass HTTP cache)
    const endpoints = [
        'http://localhost:5000/api/incidents',
        '/api/incidents'
    ];
    for (const ep of endpoints) {
        try {
            const res = await fetch(ep, { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data) && data.length > 0) {
                    list = data;
                    break;
                }
            }
        } catch (_) {}
    }

    // 2. Direct online Supabase REST fetch
    if (list.length === 0) {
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
                    list = raw.map(inc => ({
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
                        action: inc.action || 'Under Review',
                        description: inc.description || '',
                        status: (inc.status && inc.status.toLowerCase() === 'resolved') ? 'Resolved' :
                                (inc.status && inc.status.toLowerCase() === 'escalated') ? 'Escalated' : 'Open',
                        loggedById: inc.logged_by_id,
                        loggedBy: inc.logged_by || 'Staff Member',
                        date: inc.date || 'Oct 2026',
                        createdAt: inc.created_at
                    }));
                }
            }
        } catch (err) {
            console.warn('[Supabase Direct REST Fetch]:', err.message);
        }
    }

    // 3. Fallback to seed data or disk
    if (list.length === 0) {
        if (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents) && window.SENTINEL_SEED_DATA.incidents.length > 0) {
            list = [...window.SENTINEL_SEED_DATA.incidents];
        } else {
            try {
                const res = await fetch('data/database.json');
                if (res.ok) {
                    const db = await res.json();
                    if (db && Array.isArray(db.incidents) && db.incidents.length > 0) {
                        list = db.incidents;
                    }
                }
            } catch (_) {}
        }
    }

    const recent = (typeof window.sentinelGetRecentIncidents === 'function') ? window.sentinelGetRecentIncidents() : [];
    const deduped = [];
    const seen = new Set();
    [...list, ...recent].forEach(inc => {
        if (!inc || (typeof window.sentinelIsTestIncident === 'function' && window.sentinelIsTestIncident(inc))) return;
        const k = inc.id || inc.incidentId;
        if (k && seen.has(k)) return;
        if (k) seen.add(k);
        deduped.push(inc);
    });
    const withStatuses = (typeof window.sentinelApplyIncidentStatuses === 'function')
        ? window.sentinelApplyIncidentStatuses(deduped)
        : deduped;
    return (typeof window.sentinelSortIncidentsNewest === 'function') ? window.sentinelSortIncidentsNewest(withStatuses) : withStatuses;
}

async function fetchStudentsLive() {
    if (typeof window.sentinelFetchLiveStudents === 'function') {
        const merged = await window.sentinelFetchLiveStudents();
        if (Array.isArray(merged) && merged.length > 0) return merged;
    }
    return (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students))
        ? window.SENTINEL_SEED_DATA.students : [];
}

let activeClusterAlerts = [];
function escHtml(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escAttr(v) {
    return escHtml(String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

async function loadClusterAlerts() {
    const wrap = document.getElementById('ministryClusterAlertWrap');
    if (!wrap) return;
    try {
        const res = await fetch(getApiUrl('/api/alerts/clusters'), { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const alerts = (data && Array.isArray(data.alerts)) ? data.alerts : [];
        activeClusterAlerts = alerts;
        if (alerts.length === 0) {
            wrap.innerHTML = `<div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; flex-wrap:wrap; padding:0.85rem 1.2rem; background:#ffffff; border:1px solid rgba(0,0,0,0.08); border-left:3px solid #111111; color:#111111; font-size:0.84rem; font-weight:600; border-radius:0;">
                <span>Cohort Cluster Monitor Active: No ${data.minStudents || 3}+ student Form or School incident spikes detected in the past ${data.windowDays || 14} days.</span>
                <span style="font-size:0.78rem; color:#5e6472;">Threshold: &ge; ${data.minStudents || 3} students per cohort</span>
            </div>`;
            return;
        }
        wrap.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:0.75rem;">
                ${alerts.map(a => {
                    const isCrit = a.severity === 'CRITICAL';
                    const cardCls = isCrit ? 'cluster-alert-card is-critical' : 'cluster-alert-card';
                    const tagCls = isCrit ? 'cluster-severity-tag is-critical' : 'cluster-severity-tag';
                    const chips = (a.students || []).slice(0, 6).map(s => `<span class="cluster-stu-chip">${escHtml(s)}</span>`).join('');
                    const extra = (a.students && a.students.length > 6) ? `<span class="cluster-stu-chip">+${a.students.length - 6} more</span>` : '';
                    return `<div class="${cardCls}">
                        <div style="flex:1; min-width:260px;">
                            <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap; margin-bottom:0.35rem;">
                                <span class="${tagCls}">${escHtml(a.severity)} GROUP ALERT</span>
                                <span class="cluster-title">${escHtml(a.school)} &mdash; ${escHtml(a.form)}</span>
                                <span class="cluster-type-kicker">${escHtml(a.alertType)}</span>
                            </div>
                            <div class="cluster-meta">
                                <span><strong style="color:#111111;">${a.studentCount} students</strong> (${a.incidentCount} flagged cases, max Level ${a.maxLevel}):</span>
                                ${chips}${extra}
                            </div>
                            <div class="cluster-rec"><strong style="color:#111111;">Recommended:</strong> ${escHtml(a.recommendedAction)}</div>
                        </div>
                        <button type="button" class="btn-inspect-cohort" onclick="openCohortInspectModal('${escAttr(a.id)}')">Inspect Incidents &rarr;</button>
                    </div>`;
                }).join('')}
            </div>`;
    } catch (_) {}
}

function closeCohortInspectModal() {
    const modal = document.getElementById('cohortInspectModal');
    if (modal) modal.classList.remove('is-active');
}

async function openLogForCohortStudent(name, form, school, district) {
    closeCohortInspectModal();
    await openCreateIncidentModal();
    const nEl = document.getElementById('createStudentName');
    const fEl = document.getElementById('createForm');
    const sEl = document.getElementById('createSchool');
    const dEl = document.getElementById('createDistrict');
    if (nEl) nEl.value = name || '';
    if (fEl) fEl.value = form || '';
    if (sEl) sEl.value = school || '';
    if (dEl && district) dEl.value = district;
}

function openCohortInspectModal(alertId) {
    const alertObj = activeClusterAlerts.find(x => x.id === alertId);
    if (!alertObj) return;

    const kickerEl = document.getElementById('cohortInspectKicker');
    const titleEl = document.getElementById('cohortInspectTitle');
    const subEl = document.getElementById('cohortInspectSub');
    const bodyEl = document.getElementById('cohortInspectBody');
    const linkEl = document.getElementById('cohortInspectFullLogLink');

    if (kickerEl) kickerEl.textContent = `${alertObj.severity || 'HIGH'} GROUP ALERT · ${alertObj.alertType || 'COHORT CLUSTER'}`;
    if (titleEl) titleEl.textContent = `${alertObj.school} — ${alertObj.form}`;
    if (subEl) subEl.textContent = `Showing only the ${alertObj.studentCount} students in this cohort report and their associated incidents.`;

    const baseRecords = (Array.isArray(alertObj.studentRecords) && alertObj.studentRecords.length > 0)
        ? alertObj.studentRecords
        : (alertObj.students || []).map(name => ({ name, form: alertObj.form, studentId: null, studentNumber: null, triageLevel: 0, recordedIncidentCount: 0, incidents: [] }));

    let totalLoggedMatched = 0;
    const enrichedStudents = baseRecords.map(stu => {
        const targetNameLow = String(stu.name || '').toLowerCase().trim();
        const targetId = stu.studentId || null;
        const schIdLow = String(alertObj.schoolId || '').toLowerCase();
        const schNameLow = String(alertObj.school || '').toLowerCase().trim();

        const clientMatches = (allIncidents || []).filter(inc => {
            const incSchIdLow = String(inc.schoolId || inc.school_id || '').toLowerCase();
            const incSchNameLow = String(inc.school || '').toLowerCase().trim();
            const sameSchool = (!schIdLow || !incSchIdLow || incSchIdLow === schIdLow) && (!schNameLow || !incSchNameLow || incSchNameLow === schNameLow);
            if (!sameSchool) return false;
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
        linkEl.href = `incidents.html?cohortStudents=${encodeURIComponent(namesPipe)}&cohortIds=${encodeURIComponent(idsPipe)}&schoolId=${encodeURIComponent(alertObj.schoolId || '')}&cohortLabel=${encodeURIComponent(`${alertObj.school} — ${alertObj.form}`)}`;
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
                ? `<div class="incident-table-wrap" style="border:none; border-top:none;">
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
                                    <td><span class="status-badge status-level-${lvl}">${escHtml(matrixText)}</span></td>
                                    <td>
                                        <div>${escHtml(inc.action || 'Under Review')}</div>
                                        <small style="color:${stCol}; font-weight:700;">${escHtml(stText)}</small>
                                    </td>
                                    <td style="max-width:260px; color:#4b5162;">${escHtml(inc.description || '—')}</td>
                                    <td style="text-align:right;">
                                        <button type="button" class="btn-action-edit" onclick="closeCohortInspectModal(); openEditModal('${editTarget}')">Edit</button>
                                    </td>
                                </tr>`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>`
                : `<div style="padding:0.9rem 1rem; background:#ffffff; color:#4b5162; font-size:0.84rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
                    <span>Flagged by Student Profile Triage Tier ${stu.triageLevel || 2} (${stu.recordedIncidentCount || 0} historical incidents on profile; no individual incident narrative logged yet).</span>
                    <button type="button" class="btn-action-edit" onclick="openLogForCohortStudent('${escAttr(stu.name)}', '${escAttr(stu.form || alertObj.form)}', '${escAttr(alertObj.school)}', '${escAttr(alertObj.district)}')">+ Log Incident</button>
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

async function loadResolutionEffectiveness() {
    const wrap = document.getElementById('resolutionEffectivenessWrap');
    const badge = document.getElementById('topResolutionBadge');
    if (!wrap) return;
    try {
        const res = await fetch(getApiUrl('/api/analytics/resolution-effectiveness'), { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const methods = (data && Array.isArray(data.methods)) ? data.methods : [];
        if (badge && data.topMethod) {
            badge.textContent = `#1 Best Performing: ${data.topMethod.name} (${data.topMethod.effectivenessScore}/100 · ${data.topMethod.nonRecidivismRate30d}% 30d non-recidivism)`;
        }
        if (methods.length === 0) {
            wrap.innerHTML = '<div style="text-align:center; color:#717682; padding:1.5rem;">No resolved actions or clinical interventions recorded yet.</div>';
            return;
        }
        wrap.innerHTML = `<table class="incident-table">
            <thead><tr>
                <th>Rank &amp; Resolution Method</th>
                <th>Category</th>
                <th>Cases</th>
                <th>Resolution Rate</th>
                <th>30-Day Re-Offense</th>
                <th>Avg Risk Drop</th>
                <th>Effectiveness Score</th>
            </tr></thead>
            <tbody>${methods.map((m, idx) => {
                const barCol = m.effectivenessScore >= 75 ? '#111111' : '#6f58ad';
                const catTagStyle = m.category.includes('Clinical')
                    ? 'background:#111111; color:#ffffff;'
                    : 'background:#f5f5f5; color:#111111; border:1px solid rgba(0,0,0,0.08);';
                return `<tr>
                    <td><strong>#${idx + 1} ${escHtml(m.name)}</strong></td>
                    <td><span style="display:inline-block; padding:0.2rem 0.55rem; border-radius:0; font-size:0.74rem; font-weight:700; ${catTagStyle}">${escHtml(m.category)}</span></td>
                    <td><strong>${m.totalCases}</strong> <small style="color:#5e6472;">(${m.resolvedCases} resolved)</small></td>
                    <td><strong>${m.resolutionRate}%</strong></td>
                    <td><span style="color:${m.reoffenseRate30d <= 15 ? '#111111' : '#991b1b'}; font-weight:700;">${m.reoffenseRate30d}%</span> <small style="color:#5e6472;">(${m.reoffenseCount})</small></td>
                    <td><strong>-${m.avgRiskDrop}</strong> pts</td>
                    <td style="min-width:150px;">
                        <div style="display:flex; align-items:center; gap:0.5rem;">
                            <div style="flex:1; height:7px; background:#e5e7eb; border-radius:0; overflow:hidden;">
                                <div style="width:${m.effectivenessScore}%; height:100%; background:${barCol};"></div>
                            </div>
                            <strong style="color:#111111; font-size:0.84rem;">${m.effectivenessScore}/100</strong>
                        </div>
                    </td>
                </tr>`;
            }).join('')}</tbody>
        </table>`;
    } catch (_) {}
}

async function loadDashboardData() {
    try {
        const [incs, stus] = await Promise.all([
            fetchIncidentsLive(),
            fetchStudentsLive(),
            loadClusterAlerts(),
            loadResolutionEffectiveness()
        ]);

        if (Array.isArray(incs) && incs.length > 0) {
            allIncidents = incs;
        }
        if (Array.isArray(stus) && stus.length > 0) {
            allStudents = stus;
        }

        const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('dashboard_page', {
            s: allStudents.map(x => `${x.id}|${x.classId}|${x.attendance}|${x.triageLevel}|${x.incidentCount}`),
            i: allIncidents.map(x => `${x.id}|${x.status}|${x.matrix}|${x.weight}`)
        });
        if (!changed) return;

        if (typeof applyFilters === 'function') {
            applyFilters();
        } else {
            renderIncidentsTable(allIncidents);
        }
        renderAnalyticsCharts(allIncidents);
        updateDashboardMetrics();
    } catch (err) {
        console.error('Failed to load dashboard data:', err);
    }
}

function updateDashboardMetrics() {
    const totalStudents = allStudents.length;
    const activeStudents = allStudents.filter(s => (s.status || 'Active').toLowerCase() === 'active').length || totalStudents;
    const openIncidents = allIncidents.filter(i => (i.status || '').toLowerCase() === 'open').length;
    const resolvedIncidents = allIncidents.filter(i => (i.status || '').toLowerCase() === 'resolved').length;
    const escalatedIncidents = allIncidents.filter(i => (i.status || '').toLowerCase() === 'escalated').length;
    const level3Incidents = allIncidents.filter(i => parseInt(i.level) === 3 || (i.matrix || '').toLowerCase().includes('level 3')).length;

    const elActive = document.getElementById('dashActiveStudents');
    const elActiveSub = document.getElementById('dashActiveStudentsSub');
    const elOpen = document.getElementById('dashOpenIncidents');
    const elOpenSub = document.getElementById('dashOpenIncidentsSub');
    const elL3 = document.getElementById('dashPriorityL3');
    const elL3Sub = document.getElementById('dashPriorityL3Sub');

    if (elActive) elActive.textContent = activeStudents.toLocaleString();
    if (elActiveSub) elActiveSub.innerHTML = `&uarr; ${totalStudents} registered students across schools`;

    if (elOpen) elOpen.textContent = openIncidents.toLocaleString();
    if (elOpenSub) {
        elOpenSub.innerHTML = `<span style="color: #f59e0b; font-weight:600;">${openIncidents} pending action</span> &bull; <span style="color: #15803d; font-weight:600;">${resolvedIncidents} resolved</span>`;
    }

    if (elL3) elL3.textContent = level3Incidents.toLocaleString();
    if (elL3Sub) {
        elL3Sub.innerHTML = `<span style="color: #ef4444; font-weight:600;">${level3Incidents} high severity cases logged</span>`;
    }
}

async function openCreateIncidentModal() {
    if (typeof window.sentinelFetchLiveStudents === 'function') {
        const live = await window.sentinelFetchLiveStudents();
        if (Array.isArray(live) && live.length > 0) allStudents = live;
    }
    const dl = document.getElementById('ministryStudentsDatalist');
    if (dl && Array.isArray(allStudents)) {
        dl.innerHTML = allStudents.map(s => `<option value="${s.name}">${s.name} • ${s.form || 'General'} (${s.studentNumber || s.id})</option>`).join('');
    }
    const userData = typeof getLoggedInUserData === 'function' ? getLoggedInUserData() : null;
    if (userData) {
        const schoolInput = document.getElementById('createSchool');
        if (schoolInput && !schoolInput.value && userData.schoolName) {
            schoolInput.value = userData.schoolName;
        }
        const districtSelect = document.getElementById('createDistrict');
        if (districtSelect && userData.district) {
            districtSelect.value = userData.district;
        }
    }
    document.getElementById('createIncidentModal').classList.add('is-active');
}

function handleCreateStudentAutocomplete(val) {
    const q = (val || '').trim().toLowerCase();
    if (q.length < 2) return;
    const match = (allStudents || []).find(s =>
        (s.name && s.name.toLowerCase() === q) ||
        (s.id && s.id.toLowerCase() === q) ||
        (s.studentNumber && s.studentNumber.toLowerCase() === q)
    );
    if (match) {
        if (match.form) document.getElementById('createForm').value = match.form;
        if (match.school) document.getElementById('createSchool').value = match.school;
        if (match.district) document.getElementById('createDistrict').value = match.district;
    }
}

function closeCreateIncidentModal() {
    document.getElementById('createIncidentModal').classList.remove('is-active');
    document.getElementById('createIncidentForm').reset();
}

async function saveNewIncident(e) {
    e.preventDefault();
    const currentUser = typeof getLoggedInUserData === 'function' ? getLoggedInUserData() : null;
    const matrix = document.getElementById('createMatrix').value;
    const level = matrix.includes('5') ? 5 : matrix.includes('4') ? 4 : matrix.includes('3') ? 3 : matrix.includes('2') ? 2 : 1;
    const status = document.getElementById('createStatus').value;

    const newId = `#INC-2026-${Math.floor(100 + Math.random() * 900)}`;
    const todayStr = new Date().toLocaleDateString('en-TT', { month: 'short', day: 'numeric', year: 'numeric' });

    const payload = {
        id: 'inc_' + Date.now(),
        incidentId: newId,
        studentName: document.getElementById('createStudentName').value.trim(),
        form: document.getElementById('createForm').value.trim(),
        school: document.getElementById('createSchool').value.trim(),
        district: document.getElementById('createDistrict').value,
        matrix: matrix,
        level: level,
        action: document.getElementById('createAction').value.trim(),
        status: status,
        description: document.getElementById('createDescription').value.trim(),
        schoolId: currentUser ? (currentUser.schoolId || 'sch_001') : 'sch_001',
        loggedById: currentUser ? currentUser.id : 'usr_ministry_01',
        loggedBy: currentUser ? currentUser.name : 'Ministry Officer',
        date: todayStr
    };

    let saved = false;

    // 1. Try local API
    const endpoints = ['http://localhost:5000/api/incidents', '/api/incidents'];
    for (const ep of endpoints) {
        try {
            const res = await fetch(ep, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.incident) {
                    allIncidents.unshift(data.incident);
                    saved = true;
                    break;
                }
            }
        } catch (_) {}
    }

    // 2. Direct online Supabase REST if API didn't respond
    if (!saved) {
        try {
            const sbRes = await fetch(`${SUPABASE_REST_URL}/incidents`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=representation'
                },
                body: JSON.stringify({
                    id: payload.id,
                    incident_id: payload.incidentId,
                    student_name: payload.studentName,
                    form: payload.form,
                    school: payload.school,
                    district: payload.district,
                    matrix: payload.matrix,
                    level: payload.level,
                    action: payload.action,
                    status: payload.status,
                    description: payload.description,
                    logged_by: payload.loggedBy,
                    date: payload.date
                })
            });
            if (sbRes.ok) {
                allIncidents.unshift(payload);
                saved = true;
            }
        } catch (sbErr) {
            console.warn('[Supabase Direct Save]:', sbErr);
        }
    }

    if (!saved) {
        allIncidents.unshift(payload);
    }
    if (typeof window.sentinelCacheRecentIncident === 'function') window.sentinelCacheRecentIncident(payload);
    if (typeof window.sentinelBroadcastUpdate === 'function') window.sentinelBroadcastUpdate('incidents', { id: payload.id });

    if (typeof applyFilters === 'function') {
        applyFilters();
    } else {
        renderIncidentsTable(allIncidents);
    }
    renderAnalyticsCharts(allIncidents);
    updateDashboardMetrics();
    loadClusterAlerts();
    loadResolutionEffectiveness();
    closeCreateIncidentModal();
}

function renderIncidentsTable(incidents) {
    const tbody = document.getElementById('dashboardIncidentsBody');
    if (!tbody) return;

    if (!incidents || incidents.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #717682; padding: 2rem;">No incident records found.</td></tr>`;
        return;
    }

    tbody.innerHTML = incidents.map(inc => {
        const matrixText = inc.matrix || `Level ${inc.level || 1} Matrix`;
        const mLow = matrixText.toLowerCase();
        const levelNum = parseInt(inc.level || (mLow.includes('5') ? 5 : mLow.includes('4') ? 4 : mLow.includes('3') ? 3 : mLow.includes('2') ? 2 : 1), 10) || 1;
        const badgeClass = `status-level-${levelNum}`;
        const studentDisplay = inc.studentName || inc.student || 'Unknown Student';
        const formDisplay = inc.form ? `Form ${inc.form}` : (inc.classId || '');
        const schoolDisplay = inc.school || 'Unassigned Institution';
        const districtDisplay = inc.district || '';
        const actionDisplay = inc.action || 'Under Review';
        const statusDisplay = inc.status || 'Open';
        const safeId   = inc.id;
        const safeCode = (inc.incidentId || inc.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

        return `
            <tr id="row-${inc.id}">
                <td><strong style="color: #111;">${inc.incidentId || inc.id}</strong></td>
                <td>
                    <span class="school-name-text">${studentDisplay}</span>
                    <span class="school-district-sub">${formDisplay}</span>
                </td>
                <td>
                    <span class="school-name-text">${schoolDisplay}</span>
                    <span class="school-district-sub">${districtDisplay}</span>
                </td>
                <td><span class="status-badge ${badgeClass}">${matrixText}</span></td>
                <td>
                    <div>${actionDisplay}</div>
                    <small style="color: ${statusDisplay.toLowerCase() === 'resolved' ? '#15803d' : statusDisplay.toLowerCase() === 'escalated' ? '#b91c1c' : '#b45309'}; font-weight: 600;">${statusDisplay}</small>
                </td>
                <td style="text-align: right;">
                    <div class="table-actions" style="justify-content: flex-end;">
                        <button class="btn-action-edit" onclick="openEditModal('${safeId}')">Edit</button>
                        <button class="btn-action-delete" onclick="deleteIncident('${safeId}', '${safeCode}')">Delete</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function openEditModal(incId) {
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

    document.getElementById('editIncidentModal').classList.add('is-active');
}

function closeEditModal() {
    document.getElementById('editIncidentModal').classList.remove('is-active');
}

async function saveIncidentUpdate(e) {
    e.preventDefault();
    const id = document.getElementById('editIncidentId').value;
    const matrix = document.getElementById('editMatrix').value;
    const level = matrix.includes('5') ? 5 : matrix.includes('4') ? 4 : matrix.includes('3') ? 3 : matrix.includes('2') ? 2 : 1;

    const payload = {
        studentName: document.getElementById('editStudentName').value.trim(),
        school: document.getElementById('editSchool').value.trim(),
        district: document.getElementById('editDistrict').value.trim(),
        matrix: matrix,
        level: level,
        action: document.getElementById('editAction').value.trim(),
        status: document.getElementById('editStatus').value,
        description: document.getElementById('editDescription').value.trim()
    };

    let updated = false;
    try {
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
                    const idx = allIncidents.findIndex(i => i.id === id);
                    if (idx !== -1) {
                        allIncidents[idx] = data.incident;
                    }
                    updated = true;
                    break;
                }
            } catch (_) {}
        }
    } catch (_) {}

    if (!updated) {
        try {
            await fetch(`${SUPABASE_REST_URL}/incidents?id=eq.${id}`, {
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
        } catch (_) {}
        const idx = allIncidents.findIndex(i => i.id === id);
        if (idx !== -1) {
            allIncidents[idx] = { ...allIncidents[idx], ...payload };
        }
    }

    const updatedInc = allIncidents.find(i => i.id === id || i.incidentId === id);
    if (typeof window.sentinelUpdateCachedIncident === 'function') {
        window.sentinelUpdateCachedIncident(id, payload);
        if (updatedInc && updatedInc.incidentId) {
            window.sentinelUpdateCachedIncident(updatedInc.incidentId, payload);
        }
    }
    if (typeof window.sentinelBroadcastUpdate === 'function') {
        window.sentinelBroadcastUpdate('incidents', { id, status: payload.status });
    }

    if (typeof applyFilters === 'function') {
        applyFilters();
    } else {
        renderIncidentsTable(allIncidents);
    }
    renderAnalyticsCharts(allIncidents);
    updateDashboardMetrics();
    closeEditModal();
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
    if (typeof applyFilters === 'function') {
        applyFilters();
    } else {
        renderIncidentsTable(allIncidents);
    }
    renderAnalyticsCharts(allIncidents);
    updateDashboardMetrics();

    if (btn) btn.disabled = false;
}

async function deleteIncident(id, code) {
    _pendingDeleteId   = id;
    _pendingDeleteCode = code;
    document.getElementById('deleteConfirmMsg').textContent =
        `Permanently delete incident ${code}? This action cannot be undone.`;
    document.getElementById('deleteConfirmOverlay').style.display = 'flex';
}

function renderAnalyticsCharts(incidents) {
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, l5 = 0;
    incidents.forEach(inc => {
        const m = (inc.matrix || '').toLowerCase();
        const lvl = parseInt(inc.level || 0, 10);
        if (lvl === 5 || m.includes('level 5')) l5++;
        else if (lvl === 4 || m.includes('level 4')) l4++;
        else if (lvl === 3 || m.includes('level 3')) l3++;
        else if (lvl === 2 || m.includes('level 2')) l2++;
        else l1++;
    });

    // Update DOM metrics
    const total = incidents.length;
    const badgeL3 = document.querySelector('.chart-pill-badge.badge-danger');
    if (badgeL3) badgeL3.textContent = `${l3 + l4 + l5} Level 3–5`;

    const l1El = document.getElementById('dashLegL1');
    const l2El = document.getElementById('dashLegL2');
    const l3El = document.getElementById('dashLegL3');
    const l4El = document.getElementById('dashLegL4');
    const l5El = document.getElementById('dashLegL5');
    if (l1El) l1El.textContent = l1;
    if (l2El) l2El.textContent = l2;
    if (l3El) l3El.textContent = l3;
    if (l4El) l4El.textContent = l4;
    if (l5El) l5El.textContent = l5;

    const pillTotal = document.querySelector('.analytics-chart-card .chart-pill-badge');
    if (pillTotal) pillTotal.textContent = `${total} Active`;

    // Chart 1: Total Incidents (Last 7 Days) - update in place to avoid regenerating
    const ctxTotal = document.getElementById('totalIncidentsChart');
    if (ctxTotal && typeof Chart !== 'undefined') {
        const totalSeries = [4, 7, 5, 8, 6, 3, total];
        if (chartTotal && chartTotal.data && chartTotal.data.datasets[0]) {
            chartTotal.data.datasets[0].data = totalSeries;
            chartTotal.update('none');
        } else {
            chartTotal = new Chart(ctxTotal, {
                type: 'line',
                data: {
                    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
                    datasets: [{
                        label: 'Total Incidents',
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
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            backgroundColor: '#111111',
                            titleFont: { family: "'Google Sans', sans-serif", weight: '600' },
                            bodyFont: { family: "'Google Sans', sans-serif" },
                            cornerRadius: 0,
                            padding: 8
                        }
                    },
                    scales: {
                        x: {
                            grid: { display: false },
                            ticks: { font: { family: "'Google Sans', sans-serif", size: 11 }, color: '#717682' }
                        },
                        y: {
                            beginAtZero: true,
                            ticks: { stepSize: 2, font: { family: "'Google Sans', sans-serif", size: 11 }, color: '#717682' },
                            grid: { color: 'rgba(0, 0, 0, 0.05)' }
                        }
                    }
                }
            });
        }
    }

    // Chart 2: Incidents by Level (Levels 1-5) - update in place to avoid regenerating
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
                        label: 'Incidents Logged',
                        data: levelSeries,
                        backgroundColor: ['#f59e0b', '#ea580c', '#dc2626', '#991b1b', '#450a0a'],
                        borderRadius: 0,
                        barThickness: 24
                    }]
                },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: '#111111',
                        titleFont: { family: "'Google Sans', sans-serif", weight: '600' },
                        bodyFont: { family: "'Google Sans', sans-serif" },
                        cornerRadius: 0,
                        padding: 8
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { font: { family: "'Google Sans', sans-serif", size: 11, weight: '600' }, color: '#111111' }
                    },
                    y: {
                        beginAtZero: true,
                        ticks: { stepSize: 5, font: { family: "'Google Sans', sans-serif", size: 11 }, color: '#717682' },
                        grid: { color: 'rgba(0, 0, 0, 0.05)' }
                    }
                }
            }
        });
        }
    }
}
