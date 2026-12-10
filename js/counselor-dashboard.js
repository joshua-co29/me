// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Guidance Counselor Dashboard Controller (js/counselor-dashboard.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const API_BASE = 'http://localhost:5000';

let currentUser      = null;
let allIncidents     = [];
let allInterventions = [];

document.addEventListener('DOMContentLoaded', async () => {
currentUser = getLoggedInUserData();
if (!currentUser) { window.location.href = 'login.html'; return; }
const role = (currentUser.role || '').toLowerCase();
if (!role.includes('counsel') && !role.includes('guidance')) { redirectByRole(currentUser); return; }

document.getElementById('pageTitle').textContent = `Guidance Counselor`;
document.getElementById('pageSubtitle').textContent =
`${currentUser.schoolName || 'Your School'} · Student Welfare Overview`;

await Promise.all([loadIncidents(), loadInterventions(), loadCounselorEffectiveness()]);

if (typeof sentinelOnLiveSync === 'function') {
sentinelOnLiveSync(() => Promise.all([loadIncidents(), loadInterventions(), loadCounselorEffectiveness()]), { intervalMs: 8000 });
}

if (window.location.hash) {
const target = document.querySelector(window.location.hash);
if (target) {
    setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
}
}
});

async function loadIncidents() {
let fetched = null;
try {
const res = await fetch(`${API_BASE}/api/incidents/by-school/${currentUser.schoolId}`, { cache: 'no-store' });
if (res.ok) {
    const data = await res.json();
    if (Array.isArray(data)) fetched = data;
}
} catch (_) {}

if (!fetched && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents)) {
fetched = window.SENTINEL_SEED_DATA.incidents.filter(i => !currentUser.schoolId || i.schoolId === currentUser.schoolId);
}
let localIncs = [];
try { localIncs = JSON.parse(localStorage.getItem('sentinel_incidents') || '[]'); } catch (_) {}
const recentCross = (typeof window.sentinelGetRecentIncidents === 'function')
? window.sentinelGetRecentIncidents().filter(i => !currentUser.schoolId || !i.schoolId || i.schoolId === currentUser.schoolId)
: [];
const seen = new Set();
const merged = [...(fetched || []), ...recentCross, ...localIncs].filter(inc => {
const k = inc.id || inc.incidentId;
if (!k || seen.has(k)) return false;
seen.add(k);
return true;
});
const withStatuses = (typeof window.sentinelApplyIncidentStatuses === 'function')
? window.sentinelApplyIncidentStatuses(merged)
: merged;
allIncidents = (typeof window.sentinelSortIncidentsNewest === 'function') ? window.sentinelSortIncidentsNewest(withStatuses) : withStatuses;

const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('counselor_incs',
allIncidents.map(x => `${x.id}|${x.status}|${x.matrix}|${x.weight}`)
);
if (!changed) return;

await populateStudentDatalist();
updateMetrics();
renderWelfareCards();
renderLevelChart();
if (typeof searchTable === 'function') {
searchTable();
} else {
renderTable(allIncidents);
}
}

// ── Student Autocomplete & Live Intervention Registry ───────────────────────
async function populateStudentDatalist() {
const dl = document.getElementById('counselorStudentList');
if (!dl) return;
const names = new Set();
allIncidents.forEach(i => { if (i.studentName) names.add(i.studentName); });
if (typeof window.sentinelFetchLiveStudents === 'function') {
const liveStu = await window.sentinelFetchLiveStudents(currentUser ? currentUser.schoolId : null);
if (Array.isArray(liveStu)) liveStu.forEach(s => { if (s.name) names.add(s.name); });
} else if (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) {
window.SENTINEL_SEED_DATA.students.forEach(s => { if (s.name) names.add(s.name); });
}
dl.innerHTML = Array.from(names).sort().map(n => `<option value="${n}"></option>`).join('');
}

let activeCounselorForm = '';
function syncCounselorFormFilters(val) {
activeCounselorForm = val || '';
const wEl = document.getElementById('counselorWelfareFormFilter');
const iEl = document.getElementById('counselorFormFilter');
if (wEl && wEl.value !== activeCounselorForm) wEl.value = activeCounselorForm;
if (iEl && iEl.value !== activeCounselorForm) iEl.value = activeCounselorForm;
renderWelfareCards();
searchTable();
}

async function loadCounselorEffectiveness() {
const body = document.getElementById('counselorEffectivenessBody');
const badge = document.getElementById('counselorTopMethodBadge');
if (!body || !currentUser) return;
try {
const q = currentUser.schoolId ? `?schoolId=${encodeURIComponent(currentUser.schoolId)}` : '';
const res = await fetch(`${API_BASE}/api/analytics/resolution-effectiveness${q}`, { cache: 'no-store' });
if (!res.ok) return;
const data = await res.json();
const methods = (data && Array.isArray(data.methods)) ? data.methods : [];
if (badge && data.topMethod) {
    badge.textContent = `#1 Best: ${data.topMethod.name} (${data.topMethod.effectivenessScore}/100)`;
}
if (!methods.length) {
    body.innerHTML = '<div class="empty-state">No resolved cases or clinical interventions recorded yet.</div>';
    return;
}
body.innerHTML = `<table class="data-table">
    <thead><tr>
        <th>Rank &amp; Method</th><th>Category</th><th>Cases</th><th>Resolution %</th><th>30d Re-Offense</th><th>Avg Risk Drop</th><th>Effectiveness</th>
    </tr></thead>
    <tbody>${methods.map((m, i) => `<tr>
        <td><strong>#${i + 1} ${m.name}</strong></td>
        <td>${m.category}</td>
        <td>${m.totalCases} (${m.resolvedCases} resolved)</td>
        <td><strong>${m.resolutionRate}%</strong></td>
        <td><strong style="color:${m.reoffenseRate30d <= 15 ? '#065f46' : '#991b1b'};">${m.reoffenseRate30d}%</strong></td>
        <td>-${m.avgRiskDrop} pts</td>
        <td><strong style="color:${m.effectivenessScore >= 75 ? '#065f46' : '#b45309'};">${m.effectivenessScore}/100</strong></td>
    </tr>`).join('')}</tbody>
</table>`;
} catch (_) {}
}

async function loadInterventions() {
let serverList = [];
try {
const res = await fetch(`${API_BASE}/api/interventions`);
if (res.ok) {
    const data = await res.json();
    if (Array.isArray(data)) serverList = data;
}
} catch (_) {}

let localList = [];
try { localList = JSON.parse(localStorage.getItem('sentinel_interventions') || '[]'); } catch (_) {}

const seen = new Set();
allInterventions = [...localList, ...serverList].filter(iv => {
if (!iv || !iv.id || seen.has(iv.id)) return false;
seen.add(iv.id);
return !currentUser.schoolId || !iv.schoolId || iv.schoolId === currentUser.schoolId;
});
renderInterventionsTable();
}

async function submitIntervention(e) {
e.preventDefault();
const stuName = document.getElementById('ivStudentName').value.trim();
const type = document.getElementById('ivType').value;
const outcome = document.getElementById('ivOutcome').value;
const followUpDate = document.getElementById('ivFollowUp').value;
const notes = document.getElementById('ivNotes').value.trim();
if (!stuName || !notes) return;

const matchedStu = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students))
? window.SENTINEL_SEED_DATA.students.find(s => (s.name || '').toLowerCase() === stuName.toLowerCase())
: null;

const entry = {
id: 'int_' + Date.now(),
studentId: matchedStu ? matchedStu.id : null,
studentName: stuName,
schoolId: currentUser.schoolId || 'sch_001',
school: currentUser.schoolName || 'Port of Spain North Secondary',
type,
counselorName: currentUser.name || 'Guidance Officer',
outcome,
followUpDate,
notes,
createdAt: new Date().toISOString()
};

allInterventions.unshift(entry);
try {
const existing = JSON.parse(localStorage.getItem('sentinel_interventions') || '[]');
existing.unshift(entry);
localStorage.setItem('sentinel_interventions', JSON.stringify(existing));
} catch (_) {}

try {
await fetch(`${API_BASE}/api/interventions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry)
});
} catch (_) {}

document.getElementById('interventionForm').reset();
renderInterventionsTable();
}

async function updateInterventionOutcome(id, newOutcome) {
const item = allInterventions.find(iv => iv.id === id);
if (item) item.outcome = newOutcome;
try {
const list = JSON.parse(localStorage.getItem('sentinel_interventions') || '[]');
const lsItem = list.find(iv => iv.id === id);
if (lsItem) lsItem.outcome = newOutcome;
localStorage.setItem('sentinel_interventions', JSON.stringify(list));
} catch (_) {}
try {
await fetch(`${API_BASE}/api/interventions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outcome: newOutcome })
});
} catch (_) {}
}

function renderInterventionsTable() {
const body = document.getElementById('interventionsBody');
const countEl = document.getElementById('interventionCount');
if (countEl) countEl.textContent = `${allInterventions.length} logged intervention${allInterventions.length !== 1 ? 's' : ''}`;
if (!body) return;
if (!allInterventions.length) {
body.innerHTML = '<div class="empty-state">No clinical interventions logged yet. Use the form above to start tracking SSSD &amp; Guidance recovery sessions.</div>';
return;
}
body.innerHTML = `<div class="table-scroll"><table class="data-table">
<thead><tr>
    <th>Date</th><th>Student</th><th>Intervention Modality</th><th>Outcome</th><th>Follow-Up</th><th>Clinical Notes</th><th>Case File</th>
</tr></thead>
<tbody>${allInterventions.map(iv => `<tr>
    <td style="white-space:nowrap;">${fmtDate(iv.createdAt)}</td>
    <td><strong>${iv.studentName}</strong></td>
    <td>${iv.type}</td>
    <td>
        <select class="iv-input" style="padding:0.3rem 0.5rem; font-size:0.78rem;" onchange="updateInterventionOutcome('${iv.id}', this.value)">
            ${['In Progress', 'Stabilized', 'Escalated to SSSD', 'Resolved'].map(opt => `<option value="${opt}" ${iv.outcome === opt ? 'selected' : ''}>${opt}</option>`).join('')}
        </select>
    </td>
    <td style="white-space:nowrap;">${iv.followUpDate || '–'}</td>
    <td style="font-size:0.82rem; color:#4b5563; max-width:260px;">${iv.notes || '–'}</td>
    <td><button type="button" class="welfare-pdf-btn is-sssd" onclick="openCounselorPdf('${(iv.studentId || iv.studentName).replace(/'/g, "\\'")}', '${iv.studentName.replace(/'/g, "\\'")}', 'sssd')">SSSD PDF</button></td>
</tr>`).join('')}</tbody>
</table></div>`;
}

function openCounselorPdf(idOrName, fallbackName, mode) {
if (typeof window.openStatementOfConductModal !== 'function') return;
window.openStatementOfConductModal(idOrName || { name: fallbackName, school: currentUser.schoolName }, mode);
}

function updateMetrics() {
document.getElementById('metTotal').textContent    = allIncidents.length;
document.getElementById('metOpen').textContent     = allIncidents.filter(i => (i.status||'').toLowerCase() === 'open').length;
document.getElementById('metResolved').textContent = allIncidents.filter(i => (i.status||'').toLowerCase() === 'resolved').length;
// Students with 2+ incidents
const studentCounts = {};
allIncidents.forEach(i => {
if (i.studentName) studentCounts[i.studentName] = (studentCounts[i.studentName] || 0) + 1;
});
document.getElementById('metAtRisk').textContent = Object.values(studentCounts).filter(c => c >= 2).length;
}

function renderWelfareCards() {
const grid = document.getElementById('welfareGrid');
const norm = window.sentinelNormalizeForm || (f => f || '');
// Build student summary (optionally scoped by selected Form)
const students = {};
allIncidents.forEach(inc => {
if (activeCounselorForm && norm(inc.form) !== activeCounselorForm) return;
const name = inc.studentName || 'Unknown';
if (!students[name]) students[name] = { id: inc.studentId || name, name, form: inc.form, count: 0, maxLevel: 0 };
students[name].count++;
const lvl = parseInt(inc.level || inc.triageLevel) || 0;
if (lvl > students[name].maxLevel) students[name].maxLevel = lvl;
});

const atRisk = Object.values(students).filter(s => s.count >= 1).sort((a,b) => b.count - a.count).slice(0, 12);
document.getElementById('welfareCount').textContent = `${atRisk.length} student${atRisk.length !== 1 ? 's' : ''}`;

if (!atRisk.length) { grid.innerHTML = '<div class="empty-state">No students with incidents.</div>'; return; }

const lvlColors = { 1: '#b45309', 2: '#ea580c', 3: '#dc2626', 4: '#991b1b', 5: '#450a0a' };
grid.innerHTML = atRisk.map(s => {
const col = lvlColors[s.maxLevel] || '#6b7280';
const safeId = (s.id || s.name).replace(/'/g, "\\'");
const safeName = s.name.replace(/'/g, "\\'");
return `<div class="welfare-card" style="border-left: 3px solid ${col};">
    <div class="welfare-name">${s.name}</div>
    <div class="welfare-form">${s.form || '–'}</div>
    <div class="welfare-count"><strong style="color:${col};">${s.count}</strong> incident${s.count !== 1 ? 's' : ''} · Max Level ${s.maxLevel || '–'}</div>
    <div class="welfare-pdf-actions">
        <button type="button" class="welfare-pdf-btn" onclick="openCounselorPdf('${safeId}', '${safeName}', 'conduct')">Conduct PDF</button>
        <button type="button" class="welfare-pdf-btn is-sssd" onclick="openCounselorPdf('${safeId}', '${safeName}', 'sssd')">SSSD Case</button>
    </div>
</div>`;
}).join('');
}

function renderLevelChart() {
const levels = [1, 2, 3, 4, 5];
const counts = levels.map(l => allIncidents.filter(i => parseInt(i.level || i.triageLevel) === l).length);
const max    = Math.max(...counts, 1);
const colors = { 1: '#f59e0b', 2: '#ea580c', 3: '#dc2626', 4: '#991b1b', 5: '#450a0a' };
const labels = { 1: 'Level 1', 2: 'Level 2', 3: 'Level 3', 4: 'Level 4', 5: 'Level 5' };
const el     = document.getElementById('levelChart');

const highSeverityCount = counts[2] + counts[3] + counts[4];
el.innerHTML = levels.map((l, i) => {
const pct = Math.round((counts[i] / max) * 100);
return `<div class="bar-row">
    <div class="bar-label">${labels[l]}</div>
    <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${colors[l]};"></div></div>
    <div class="bar-count">${counts[i]}</div>
</div>`;
}).join('') + `<div style="margin-top:1rem; font-size:0.8rem; color:#6b7280;">
${highSeverityCount} Level 3–5 incident${highSeverityCount !== 1 ? 's' : ''} requiring SSSD / Guidance oversight
</div>`;
}

function renderTable(incidents) {
const el = document.getElementById('incidentsBody');
document.getElementById('incidentCount').textContent = `${incidents.length} record${incidents.length !== 1 ? 's' : ''}`;

if (!incidents.length) {
el.innerHTML = '<div class="empty-state">No incidents match this search.</div>'; return;
}
el.innerHTML = `<div class="table-scroll"><table class="data-table">
<thead><tr>
    <th>Date</th><th>Student</th><th>Form</th><th>Incident</th>
    <th>Level</th><th>Status</th><th>Action</th><th>Logged By</th>
</tr></thead>
<tbody>${incidents.map(inc => `<tr>
    <td style="white-space:nowrap;">${fmtDate(inc.date)}</td>
    <td><strong>${inc.studentName || '–'}</strong></td>
    <td style="color:#5243aa;font-weight:600;">${inc.form || '–'}</td>
    <td>${inc.matrix || '–'}</td>
    <td>${lvlBadge(inc.level || inc.triageLevel)}</td>
    <td>${statusPill(inc.status)}</td>
    <td style="color:#6b7280;font-size:0.82rem;max-width:180px;">${inc.action || '–'}</td>
    <td style="color:#6b7280;font-size:0.82rem;">${inc.loggedBy || '–'}</td>
</tr>`).join('')}</tbody>
</table></div>`;
}

function searchTable() {
const q = document.getElementById('searchInput').value.toLowerCase();
const norm = window.sentinelNormalizeForm || (f => f || '');
const filtered = allIncidents.filter(i => {
if (activeCounselorForm && norm(i.form) !== activeCounselorForm) return false;
if (!q) return true;
return (i.studentName||'').toLowerCase().includes(q) ||
    (i.form||'').toLowerCase().includes(q) ||
    (i.matrix||'').toLowerCase().includes(q) ||
    (i.loggedBy||'').toLowerCase().includes(q);
});
renderTable(filtered);
}

function lvlBadge(lvl) {
const n = parseInt(lvl) || 0;
if (n === 1) return `<span class="badge-l1">Level 1</span>`;
if (n === 2) return `<span class="badge-l2">Level 2</span>`;
if (n === 3) return `<span class="badge-l3">Level 3</span>`;
if (n === 4) return `<span class="badge-l4">Level 4</span>`;
if (n === 5) return `<span class="badge-l5">Level 5</span>`;
return `<span class="badge-l0">–</span>`;
}
function statusPill(s) {
const v = (s||'').toLowerCase();
if (v === 'open')      return `<span class="status-pill status-open">Open</span>`;
if (v === 'resolved')  return `<span class="status-pill status-resolved">Resolved</span>`;
if (v === 'escalated') return `<span class="status-pill status-escalated">Escalated</span>`;
return `<span class="status-pill status-open">Open</span>`;
}
function fmtDate(d) {
if (!d) return '–';
try { return new Date(d).toLocaleDateString('en-TT', { day:'numeric', month:'short', year:'numeric' }); }
catch { return d; }
}
