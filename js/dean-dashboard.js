// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Dean of Discipline Dashboard Controller (js/dean-dashboard.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

let currentUser  = null;
let allIncidents = [];
let allStudents  = [];
let allClasses   = [];

let activeFormFilter   = 'All';
let activeStatusFilter = 'All';
let activeStudentForm  = 'All';
let selectedClassId    = null;

// ── BOOT ──────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    currentUser = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    if (!currentUser) { window.location.href = 'login.html'; return; }

    const role = (currentUser.role || '').toLowerCase();
    if (!role.includes('dean')) {
        if (typeof redirectByRole === 'function') redirectByRole(currentUser);
        else window.location.href = 'dashboard.html';
        return;
    }

    // Personalise hero
    const firstName = (currentUser.firstName || (currentUser.name || '').split(' ')[0] || 'Dean');
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning,' : hour < 17 ? 'Good afternoon,' : 'Good evening,';
    document.getElementById('heroGreeting').textContent = greeting;
    document.getElementById('heroName').textContent     = firstName;
    document.getElementById('heroBadge').textContent    = `⚠ ${currentUser.schoolName || 'Dean of Discipline'}`;
    document.getElementById('heroDesc').textContent     =
        `School-wide discipline overview for ${currentUser.schoolName || 'your school'} — incidents, escalations, class attendance, and all enrolled students.`;

    await Promise.all([loadAllData()]);

    // Check if URL requests new incident form
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('action') === 'new' || window.location.hash === '#new' || window.location.hash === '#log-incident') {
        setTimeout(() => toggleDeanLogForm(true), 300);
    } else if (window.location.hash) {
        // Scroll to anchor if URL has hash
        const target = document.querySelector(window.location.hash);
        if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
    }
    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(loadAllData, { intervalMs: 8000 });
    }
});

// ── DATA LOAD ─────────────────────────────────────────────────────────
async function loadAllData() {
    const schId   = currentUser.schoolId   || 'sch_001';
    const schName = currentUser.schoolName  || '';

    // Pull from seed data
    if (window.SENTINEL_SEED_DATA) {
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
        if (Array.isArray(window.SENTINEL_SEED_DATA.classes)) {
            allClasses = window.SENTINEL_SEED_DATA.classes.filter(c =>
                (c.schoolId || c.school_id) === schId
            );
        }
    }

    // Try API live refresh (with no-store cache + cross-page recent buffer merge)
    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';

        const [studRes, incRes] = await Promise.all([
            fetch(`${apiBase}/api/students/by-school/${schId}`, { cache: 'no-store' }).catch(() => null),
            fetch(`${apiBase}/api/incidents/by-school/${schId}`, { cache: 'no-store' }).catch(() => null)
        ]);

        if (studRes && studRes.ok) {
            const d = await studRes.json();
            if (Array.isArray(d) && d.length > 0) allStudents = d;
        }
        if (typeof window.sentinelFetchLiveStudents === 'function') {
            const mergedStu = await window.sentinelFetchLiveStudents(schId);
            if (Array.isArray(mergedStu) && mergedStu.length > 0) allStudents = mergedStu;
        }
        if (incRes && incRes.ok) {
            const d = await incRes.json();
            if (Array.isArray(d) && d.length > 0) allIncidents = d;
        }
    } catch (_) {}

    // Synthesize classes from students if no class data
    if (allClasses.length === 0 && allStudents.length > 0) {
        const classMap = {};
        allStudents.forEach(s => {
            const key = s.classId || s.form || 'Unknown';
            if (!classMap[key]) {
                classMap[key] = {
                    id: key,
                    label: s.classId || s.form || 'Unknown',
                    form: s.form || key,
                    schoolId: schId,
                    students: []
                };
            }
            classMap[key].students.push(s);
        });
        allClasses = Object.values(classMap);
    }

    // Restore any locally logged / cross-page recent incidents for this school
    try {
        const recentCross = (typeof window.sentinelGetRecentIncidents === 'function') ? window.sentinelGetRecentIncidents() : [];
        const localList = JSON.parse(localStorage.getItem('sentinel_incidents') || '[]');
        [...recentCross, ...localList].forEach(inc => {
            const exists = allIncidents.some(i => i.id === inc.id || i.incidentId === inc.incidentId);
            if (!exists && (!inc.schoolId || inc.schoolId === schId)) {
                allIncidents.unshift(inc);
            }
        });
    } catch (_) {}

    if (typeof window.sentinelSortIncidentsNewest === 'function') {
        allIncidents = window.sentinelSortIncidentsNewest(allIncidents);
    }

    restoreLocalStatuses();
    populateDeanStudentsDatalist();
    renderMetrics();
    renderBarChart();
    renderIncidentFilters();
    renderIncidentsTable();
    renderClassAttGrid();
    renderStudentFilters();
    renderStudentsTable();
}

// ── METRICS ───────────────────────────────────────────────────────────
function renderMetrics() {
    document.getElementById('metTotal').textContent     = allIncidents.length;
    document.getElementById('metEscalated').textContent = allIncidents.filter(i => (i.status || '').toLowerCase() === 'escalated').length;
    document.getElementById('metOpen').textContent      = allIncidents.filter(i => (i.status || '').toLowerCase() === 'open').length;
    document.getElementById('metStudents').textContent  = allStudents.length;
}

// ── BAR CHART ─────────────────────────────────────────────────────────
function renderBarChart() {
    const forms = [...new Set(allIncidents.map(i => i.form).filter(Boolean))].sort();
    const max   = Math.max(...forms.map(f => allIncidents.filter(i => i.form === f).length), 1);
    const colors = ['#ea580c', '#b45309', '#991b1b', '#7c72d8', '#065f46', '#1d4ed8'];
    const wrap = document.getElementById('barChartWrap');

    if (!forms.length) {
        wrap.innerHTML = '<div class="empty-state">No incident data available.</div>';
        return;
    }

    wrap.innerHTML = forms.map((f, idx) => {
        const cnt = allIncidents.filter(i => i.form === f).length;
        const pct = Math.round((cnt / max) * 100);
        const col = colors[idx % colors.length];
        return `<div class="bar-row">
            <div class="bar-label">${f}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${col};"></div></div>
            <div class="bar-count">${cnt}</div>
        </div>`;
    }).join('');
}

// ── INCIDENTS ─────────────────────────────────────────────────────────
function renderIncidentFilters() {
    const norm = window.sentinelNormalizeForm || (f => f || 'General');
    const forms   = ['All', ...[...new Set(allIncidents.map(i => i.form ? norm(i.form) : '').filter(Boolean))].sort()];
    const statuses = ['All', 'Open', 'Escalated', 'Resolved'];

    document.getElementById('formFilterPills').innerHTML = forms.map(f =>
        `<button class="pill ${f === activeFormFilter ? 'active' : ''}" onclick="setFormFilter('${f}')">${f === 'All' ? 'All Forms' : f}</button>`
    ).join('');

    document.getElementById('statusFilterPills').innerHTML = statuses.map(s =>
        `<button class="pill ${s === activeStatusFilter ? (s === 'Escalated' ? 'esc-active' : 'active') : ''}" onclick="setStatusFilter('${s}')">${s}</button>`
    ).join('');
}

function setFormFilter(form) {
    activeFormFilter = form;
    renderIncidentFilters();
    renderIncidentsTable();
}

function setStatusFilter(status) {
    activeStatusFilter = status;
    renderIncidentFilters();
    renderIncidentsTable();
}

function filterIncidents() {
    try {
        const el = document.getElementById('incidentSearchInput');
        if (el) sessionStorage.setItem('sentinel_dean_inc_search', el.value);
    } catch (_) {}
    renderIncidentsTable();
}

function getFilteredIncidents() {
    const searchEl = document.getElementById('incidentSearchInput');
    try {
        if (searchEl && !searchEl.value) {
            const saved = sessionStorage.getItem('sentinel_dean_inc_search');
            if (saved) searchEl.value = saved;
        }
    } catch (_) {}
    const query = (searchEl?.value || '').toLowerCase().trim();
    const norm = window.sentinelNormalizeForm || (f => f || '');
    return allIncidents.filter(i => {
        if (activeFormFilter !== 'All' && norm(i.form) !== activeFormFilter) return false;
        if (activeStatusFilter !== 'All' && (i.status || '').toLowerCase() !== activeStatusFilter.toLowerCase()) return false;
        if (query) {
            const name = (i.studentName || '').toLowerCase();
            const type = (i.matrix || i.type || '').toLowerCase();
            if (!name.includes(query) && !type.includes(query)) return false;
        }
        return true;
    });
}

function renderIncidentsTable() {
    const incidents = getFilteredIncidents();
    const wrap = document.getElementById('incidentsTableWrap');
    document.getElementById('incidentCount').textContent = `${incidents.length} record${incidents.length !== 1 ? 's' : ''}`;

    if (!incidents.length) {
        wrap.innerHTML = '<div class="empty-state">No incidents match the current filters.</div>';
        return;
    }

    const isDean = (currentUser && (currentUser.role || '').toLowerCase().includes('dean'));

    wrap.innerHTML = `<div class="table-scroll"><table class="data-table">
        <thead><tr>
            <th>Date</th>
            <th>Student</th>
            <th>Form</th>
            <th>Class</th>
            <th>Incident Type</th>
            <th>Level</th>
            <th>Status</th>
            <th>Logged By</th>
            ${isDean ? '<th style="text-align:right;">Action</th>' : ''}
        </tr></thead>
        <tbody>
        ${incidents.map(inc => `<tr>
            <td style="white-space:nowrap;">${fmtDate(inc.date)}</td>
            <td><strong>${inc.studentName || '–'}</strong></td>
            <td><span class="form-tag">${inc.form || '–'}</span></td>
            <td style="color:#5243aa;font-weight:600;">${inc.classId || '–'}</td>
            <td>${inc.matrix || inc.type || '–'}</td>
            <td>${levelBadge(inc.level || inc.triageLevel)}</td>
            <td id="statusCell_${inc.id}">${statusPill(inc.status)}</td>
            <td style="color:#6b7280;font-size:0.82rem;">${inc.loggedBy || '–'}</td>
            ${isDean ? `<td style="text-align:right;">
                <button type="button" class="btn-edit-status" onclick="openEditModal('${inc.id}')">
                    <svg viewBox="0 0 20 20" fill="currentColor"><path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z"/></svg>
                    Edit
                </button>
            </td>` : ''}
        </tr>`).join('')}
        </tbody>
    </table></div>`;
}

// ── EDIT STATUS MODAL ─────────────────────────────────────────────────
let editingIncidentId = null;

function openEditModal(incidentId) {
    // Guard: only deans
    if (!currentUser || !(currentUser.role || '').toLowerCase().includes('dean')) {
        showToast('⛔ Only the Dean of Discipline can update incident status.');
        return;
    }

    const inc = allIncidents.find(i => i.id === incidentId || String(i.id) === String(incidentId));
    if (!inc) return;

    editingIncidentId = incidentId;

    // Populate modal info
    document.getElementById('editModalStudent').textContent =
        inc.studentName || '–';
    document.getElementById('editModalMeta').textContent =
        `${inc.form || ''} · ${inc.classId || ''} · ${inc.matrix || inc.type || '–'} · ${fmtDate(inc.date)}`;

    // Set the radio to match current status
    const currentStatus = (inc.status || 'open').toLowerCase();
    document.querySelectorAll('input[name="incidentStatus"]').forEach(radio => {
        radio.checked = radio.value === currentStatus;
    });
    highlightOption();

    // Clear note
    document.getElementById('editStatusNote').value = '';

    // Show modal
    document.getElementById('editIncidentModal').classList.add('is-open');
}

function closeEditModal() {
    document.getElementById('editIncidentModal').classList.remove('is-open');
    editingIncidentId = null;
}

function highlightOption() {
    const selected = document.querySelector('input[name="incidentStatus"]:checked')?.value;
    const map = { open: 'optOpen', escalated: 'optEscalated', resolved: 'optResolved' };
    Object.values(map).forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.remove('is-selected');
    });
    if (selected && map[selected]) {
        const el = document.getElementById(map[selected]);
        if (el) el.classList.add('is-selected');
    }
}

async function saveIncidentStatus() {
    // Double-check role
    if (!currentUser || !(currentUser.role || '').toLowerCase().includes('dean')) {
        showToast('⛔ Permission denied.');
        closeEditModal();
        return;
    }

    const selectedStatus = document.querySelector('input[name="incidentStatus"]:checked')?.value;
    if (!selectedStatus) {
        showToast('⚠ Please select a status first.');
        return;
    }

    const inc = allIncidents.find(i => i.id === editingIncidentId || String(i.id) === String(editingIncidentId));
    if (!inc) { closeEditModal(); return; }

    const prevStatus = inc.status;
    inc.status = selectedStatus; // update in-memory

    // Update the status cell in the DOM immediately
    const cell = document.getElementById(`statusCell_${editingIncidentId}`);
    if (cell) cell.innerHTML = statusPill(selectedStatus);

    // Persist to localStorage & cross-page recent cache
    try {
        const saved = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}');
        saved[editingIncidentId] = { status: selectedStatus, updatedBy: currentUser.id, updatedAt: new Date().toISOString() };
        if (inc.incidentId) {
            saved[inc.incidentId] = { status: selectedStatus, updatedBy: currentUser.id, updatedAt: new Date().toISOString() };
        }
        localStorage.setItem('sentinel_inc_statuses', JSON.stringify(saved));
    } catch (_) {}
    if (typeof window.sentinelUpdateCachedIncident === 'function') {
        window.sentinelUpdateCachedIncident(editingIncidentId, { status: selectedStatus });
        if (inc.incidentId) window.sentinelUpdateCachedIncident(inc.incidentId, { status: selectedStatus });
    }

    // Try API & Supabase
    try {
        const patchUrl = (typeof window.sentinelGetApiUrl === 'function')
            ? window.sentinelGetApiUrl(`/api/incidents/${editingIncidentId}`)
            : `http://localhost:5000/api/incidents/${editingIncidentId}`;
        await fetch(patchUrl, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: selectedStatus })
        }).catch(() => null);

        await fetch(`${SUPABASE_REST_URL}/incidents?id=eq.${editingIncidentId}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
            },
            body: JSON.stringify({ status: selectedStatus })
        }).catch(() => null);
    } catch (_) {}

    if (typeof window.sentinelBroadcastUpdate === 'function') {
        window.sentinelBroadcastUpdate('incidents', { id: editingIncidentId, status: selectedStatus });
    }

    // Refresh metrics counts
    renderMetrics();
    renderIncidentFilters();

    const statusLabel = selectedStatus.charAt(0).toUpperCase() + selectedStatus.slice(1);
    showToast(`✓ Status updated to "${statusLabel}" for ${inc.studentName || 'incident'}`);
    closeEditModal();
}

// ── LOG INCIDENT FORM (ABOVE TABLE) ───────────────────────────────────
function toggleDeanLogForm(forceOpen) {
    const wrap = document.getElementById('deanLogFormSection');
    const btn = document.getElementById('btnLogIncidentAboveTable');
    if (!wrap) return;

    const isOpen = (typeof forceOpen === 'boolean') ? forceOpen : (wrap.style.display === 'none');
    wrap.style.display = isOpen ? 'block' : 'none';
    if (btn) {
        btn.innerHTML = isOpen
            ? '✕ Close Form'
            : `<svg viewBox="0 0 20 20" fill="currentColor" style="width:14px;height:14px;"><path fill-rule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clip-rule="evenodd"/></svg> Log Incident`;
    }

    if (isOpen) {
        // Ensure date defaults to today
        const dateEl = document.getElementById('deanIncDate');
        if (dateEl && !dateEl.value) {
            dateEl.value = new Date().toISOString().split('T')[0];
        }
        populateDeanStudentsDatalist();
        wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTimeout(() => {
            const sInput = document.getElementById('deanIncStudent');
            if (sInput) sInput.focus();
        }, 150);
    }
}

function populateDeanStudentsDatalist() {
    const dl = document.getElementById('deanStudentsDatalist');
    if (!dl) return;
    dl.innerHTML = allStudents.map(s => {
        const sName = s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'Student';
        const sId = s.studentId || s.studentNumber || s.id || '';
        const sForm = s.form || '';
        return `<option value="${sName}">${sName} • ${sForm} (${sId})</option>`;
    }).join('');
}

function handleDeanStudentSelect(query) {
    const clean = (query || '').toLowerCase().trim();
    const badge = document.getElementById('deanStuVerified');
    const formInput = document.getElementById('deanIncForm');

    const match = allStudents.find(s => {
        const name = (s.name || `${s.firstName || ''} ${s.lastName || ''}`).toLowerCase();
        const id = (s.studentId || s.studentNumber || s.id || '').toLowerCase();
        return name === clean || id === clean || `${name} •`.toLowerCase().startsWith(clean);
    });

    if (match) {
        if (badge) badge.style.display = 'block';
        if (formInput && !formInput.value) {
            formInput.value = match.form || match.classId || '';
        }
    } else {
        if (badge) badge.style.display = 'none';
    }
}

function handleDeanMatrixChange(val) {
    const actionEl = document.getElementById('deanIncAction');
    if (!actionEl) return;
    if (val === 'Level 5 Matrix') {
        actionEl.value = 'Ministry Escalated Review';
    } else if (val === 'Level 4 Matrix') {
        actionEl.value = 'Administrative Suspension';
    } else if (val === 'Level 3 Matrix') {
        actionEl.value = 'Dean Formal Review';
    } else if (val === 'Level 2 Matrix' && !actionEl.value) {
        actionEl.value = 'Parent Conference Logged';
    } else if (val === 'Level 1 Matrix' && !actionEl.value) {
        actionEl.value = 'Classroom Privileges Review / Reflection Log';
    }
}

async function submitDeanIncident(e) {
    e.preventDefault();
    const errBox = document.getElementById('deanLogFormError');
    if (errBox) errBox.style.display = 'none';

    const studentName = document.getElementById('deanIncStudent').value.trim();
    const formVal     = document.getElementById('deanIncForm').value.trim();
    const dateVal     = document.getElementById('deanIncDate').value;
    const locVal      = document.getElementById('deanIncLocation').value;
    const matrixVal   = document.getElementById('deanIncMatrix').value;
    const actionVal   = document.getElementById('deanIncAction').value;
    const descVal     = document.getElementById('deanIncDesc').value.trim();

    if (studentName.length < 3) {
        showDeanFormError('Please enter a valid student name (at least 3 characters).');
        return;
    }
    if (descVal.length < 25) {
        showDeanFormError(`Please provide a detailed factual description (minimum 25 characters; currently ${descVal.length}).`);
        return;
    }

    const levelNum = matrixVal.includes('5') ? 5 : matrixVal.includes('4') ? 4 : matrixVal.includes('3') ? 3 : matrixVal.includes('2') ? 2 : 1;
    const matchStudent = allStudents.find(s => {
        const name = (s.name || `${s.firstName || ''} ${s.lastName || ''}`).toLowerCase();
        return name === studentName.toLowerCase();
    });

    const newIncident = {
        id: 'inc_' + Date.now(),
        incidentId: 'INC-2026-' + Math.floor(1000 + Math.random() * 9000),
        studentName: studentName,
        studentId: matchStudent ? (matchStudent.studentId || matchStudent.id) : null,
        form: formVal || (matchStudent ? matchStudent.form : 'Form 1'),
        classId: (matchStudent && matchStudent.classId) ? matchStudent.classId : formVal,
        date: dateVal,
        location: locVal,
        school: currentUser.schoolName || 'Port of Spain North Secondary',
        schoolId: currentUser.schoolId || 'sch_001',
        district: currentUser.district || 'St. George East District',
        matrix: matrixVal,
        level: levelNum,
        action: actionVal,
        status: 'Open',
        description: descVal,
        loggedById: currentUser.id || 'usr_dean_01',
        loggedBy: currentUser.name || 'Dean of Discipline',
        loggedByRole: currentUser.role || 'Dean of Discipline',
        createdAt: new Date().toISOString()
    };

    // 1. Add to in-memory list at top & cross-page buffer
    allIncidents.unshift(newIncident);
    if (typeof window.sentinelCacheRecentIncident === 'function') window.sentinelCacheRecentIncident(newIncident);

    // 2. Persist to localStorage
    try {
        const localList = JSON.parse(localStorage.getItem('sentinel_incidents') || '[]');
        localList.unshift(newIncident);
        localStorage.setItem('sentinel_incidents', JSON.stringify(localList));
    } catch (_) {}

    // 3. Sync to API (fallback to Supabase REST with snake_case schema only if API fails)
    let apiSaved = false;
    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        const apiRes = await fetch(`${apiBase}/api/incidents`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newIncident)
        }).catch(() => null);
        if (apiRes && apiRes.ok) apiSaved = true;

        if (!apiSaved) {
            await fetch(`${SUPABASE_REST_URL}/incidents`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify({
                    id: newIncident.id,
                    incident_id: newIncident.incidentId,
                    student_id: newIncident.studentId || null,
                    student_name: newIncident.studentName,
                    class_id: newIncident.classId || null,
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
            }).catch(() => null);
        }
    } catch (_) {}
    if (typeof window.sentinelBroadcastUpdate === 'function') window.sentinelBroadcastUpdate('incidents', { id: newIncident.id });

    // 4. Update UI
    renderMetrics();
    renderBarChart();
    renderIncidentFilters();
    renderIncidentsTable();

    showToast(`✓ Incident ${newIncident.incidentId} logged for ${studentName}`);

    // Reset and close form
    e.target.reset();
    const verified = document.getElementById('deanStuVerified');
    if (verified) verified.style.display = 'none';
    toggleDeanLogForm(false);
}

function showDeanFormError(msg) {
    const errBox = document.getElementById('deanLogFormError');
    if (errBox) {
        errBox.textContent = '⚠ ' + msg;
        errBox.style.display = 'block';
        errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

// ── CLASS ATTENDANCE GRID ─────────────────────────────────────────────
function renderClassAttGrid() {
    const grid = document.getElementById('attClassGrid');
    document.getElementById('classCount').textContent = `${allClasses.length} class${allClasses.length !== 1 ? 'es' : ''}`;

    if (!allClasses.length) {
        grid.innerHTML = '<div class="empty-state">No class data available.</div>';
        return;
    }

    grid.innerHTML = allClasses.map(cls => {
        const classStudents = allStudents.filter(s =>
            (s.classId && s.classId === cls.id) ||
            (cls.form && s.form && s.form === cls.form)
        );
        const count = classStudents.length;
        const avgAtt = count > 0
            ? Math.round(classStudents.reduce((sum, s) => sum + (Number(s.attendance) || 85), 0) / count)
            : 0;
        const rateClass = avgAtt >= 85 ? 'good' : avgAtt >= 70 ? 'warn' : 'risk';
        const isSelected = cls.id === selectedClassId ? 'is-selected' : '';

        return `<div class="att-class-box ${isSelected}" onclick="selectClassDetail('${cls.id}')">
            <div class="att-class-name">${cls.label || cls.id}</div>
            <div class="att-class-form">${cls.form || 'Form'}</div>
            <div class="att-class-rate ${rateClass}">${avgAtt}%</div>
            <div class="att-class-meta">${count} student${count !== 1 ? 's' : ''} enrolled</div>
        </div>`;
    }).join('');
}

function selectClassDetail(classId) {
    selectedClassId = classId;
    renderClassAttGrid(); // re-render to show selection

    const cls = allClasses.find(c => c.id === classId);
    if (!cls) return;

    const classStudents = allStudents.filter(s =>
        (s.classId && s.classId === cls.id) ||
        (cls.form && s.form && s.form === cls.form)
    );

    const detailWrap  = document.getElementById('classAttDetailWrap');
    const titleEl     = document.getElementById('classAttDetailTitle');
    const subEl       = document.getElementById('classAttDetailSub');
    const countEl     = document.getElementById('classAttDetailCount');
    const tableWrap   = document.getElementById('classAttDetailTable');

    titleEl.textContent = `${cls.label || cls.id} — Attendance Roll`;
    subEl.textContent   = `${cls.form || ''} · Enrolled students and their attendance rates`;
    countEl.textContent = `${classStudents.length} student${classStudents.length !== 1 ? 's' : ''}`;
    detailWrap.style.display = 'block';

    if (!classStudents.length) {
        tableWrap.innerHTML = '<div class="empty-state">No students found for this class.</div>';
        return;
    }

    tableWrap.innerHTML = `<div class="table-scroll"><table class="data-table">
        <thead><tr>
            <th>Student Name</th>
            <th>Student ID</th>
            <th>Form</th>
            <th>Attendance</th>
            <th>Incidents</th>
            <th>Status</th>
        </tr></thead>
        <tbody>
        ${classStudents.map(s => {
            const sName = s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'Student';
            const sId   = s.studentId || s.studentNumber || s.id || '–';
            const att   = Number(s.attendance) || 85;
            const attCls = att >= 85 ? 'att-good' : att >= 70 ? 'att-warn' : 'att-risk';
            const incCount = s.incidentCount !== undefined ? s.incidentCount
                : allIncidents.filter(i => i.studentId === s.id || (i.studentName || '').toLowerCase() === sName.toLowerCase()).length;
            return `<tr>
                <td><strong>${sName}</strong></td>
                <td style="font-family:monospace;font-size:0.8rem;color:#555;">${sId}</td>
                <td><span class="form-tag">${s.form || '–'}</span></td>
                <td><span class="att-badge ${attCls}">${att}%</span></td>
                <td><strong style="color:${incCount > 2 ? '#991b1b' : '#111'};">${incCount}</strong></td>
                <td><span class="status-pill status-active">${s.status || 'Active'}</span></td>
            </tr>`;
        }).join('')}
        </tbody>
    </table></div>`;

    detailWrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ── ALL STUDENTS ──────────────────────────────────────────────────────
function renderStudentFilters() {
    const norm = window.sentinelNormalizeForm || (f => f || 'General');
    const forms = ['All', ...[...new Set(allStudents.map(s => s.form ? norm(s.form) : '').filter(Boolean))].sort()];
    document.getElementById('studentFormPills').innerHTML = forms.map(f =>
        `<button class="pill ${f === activeStudentForm ? 'active' : ''}" onclick="setStudentForm('${f}')">${f === 'All' ? 'All Forms' : f}</button>`
    ).join('');
}

function setStudentForm(form) {
    activeStudentForm = form;
    renderStudentFilters();
    renderStudentsTable();
}

function filterStudents() {
    try {
        const el = document.getElementById('studentSearchInput');
        if (el) sessionStorage.setItem('sentinel_dean_stu_search', el.value);
    } catch (_) {}
    renderStudentsTable();
}

function renderStudentsTable() {
    const searchEl = document.getElementById('studentSearchInput');
    try {
        if (searchEl && !searchEl.value) {
            const saved = sessionStorage.getItem('sentinel_dean_stu_search');
            if (saved) searchEl.value = saved;
        }
    } catch (_) {}
    const query = (searchEl?.value || '').toLowerCase().trim();
    const norm = window.sentinelNormalizeForm || (f => f || '');
    let students = allStudents.filter(s => {
        if (activeStudentForm !== 'All' && norm(s.form) !== activeStudentForm) return false;
        if (query) {
            const name = (s.name || `${s.firstName || ''} ${s.lastName || ''}`).toLowerCase();
            const id   = (s.studentId || s.studentNumber || s.id || '').toLowerCase();
            if (!name.includes(query) && !id.includes(query)) return false;
        }
        return true;
    });

    const wrap = document.getElementById('studentsTableWrap');
    document.getElementById('studentCount').textContent = `${students.length} student${students.length !== 1 ? 's' : ''}`;

    if (!students.length) {
        wrap.innerHTML = '<div class="empty-state">No students match the current filter.</div>';
        return;
    }

    wrap.innerHTML = `<div class="table-scroll"><table class="data-table">
        <thead><tr>
            <th>Student Name</th>
            <th>Student ID</th>
            <th>Form</th>
            <th>Class</th>
            <th>Attendance</th>
            <th>Incidents</th>
            <th>Triage Level</th>
            <th>Status</th>
            <th style="text-align:right;">Official Record</th>
        </tr></thead>
        <tbody>
        ${students.map(s => {
            const sName = s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'Student';
            const sId   = s.studentId || s.studentNumber || s.id || '–';
            const rawId = (s.id || sId).replace(/'/g, "\\'");
            const att   = Number(localStorage.getItem(`sentinel_att_rate_${s.id}`) || s.attendance) || 85;
            const attCls = att >= 85 ? 'att-good' : att >= 70 ? 'att-warn' : 'att-risk';
            const incCount = s.incidentCount !== undefined ? s.incidentCount
                : allIncidents.filter(i => i.studentId === s.id || (i.studentName || '').toLowerCase() === sName.toLowerCase()).length;
            return `<tr>
                <td><strong>${sName}</strong></td>
                <td style="font-family:monospace;font-size:0.8rem;color:#555;">${sId}</td>
                <td><span class="form-tag">${s.form || '–'}</span></td>
                <td style="color:#5243aa;font-weight:600;">${s.classId || '–'}</td>
                <td><span class="att-badge ${attCls}">${att}%</span></td>
                <td><strong style="color:${incCount > 2 ? '#991b1b' : '#111'};">${incCount}</strong></td>
                <td>${levelBadge(s.triageLevel)}</td>
                <td><span class="status-pill status-active">${s.status || 'Active'}</span></td>
                <td style="text-align:right; white-space:nowrap;">
                    <button type="button" class="btn-edit-status" onclick="if (typeof openStatementOfConductModal === 'function') openStatementOfConductModal('${rawId}', 'conduct')">Conduct PDF</button>
                    <button type="button" class="btn-edit-status" style="margin-left:0.3rem; border-color:#7f1d1d; color:#7f1d1d;" onclick="if (typeof openStatementOfConductModal === 'function') openStatementOfConductModal('${rawId}', 'sssd')">SSSD PDF</button>
                </td>
            </tr>`;
        }).join('')}
        </tbody>
    </table></div>`;
}

// ── HELPERS ───────────────────────────────────────────────────────────
function levelBadge(lvl) {
    const n = parseInt(lvl) || 0;
    if (n === 1) return `<span class="level-badge level-1">Level 1</span>`;
    if (n === 2) return `<span class="level-badge level-2">Level 2</span>`;
    if (n === 3) return `<span class="level-badge level-3">Level 3 ⚠</span>`;
    if (n === 4) return `<span class="level-badge level-4">Level 4 ⚠</span>`;
    if (n === 5) return `<span class="level-badge level-5">Level 5 CRITICAL</span>`;
    return `<span class="level-badge level-0">–</span>`;
}

function statusPill(s) {
    const v = (s || '').toLowerCase();
    if (v === 'open')      return `<span class="status-pill status-open">Open</span>`;
    if (v === 'resolved')  return `<span class="status-pill status-resolved">Resolved</span>`;
    if (v === 'escalated') return `<span class="status-pill status-escalated">Escalated ↑</span>`;
    return `<span class="status-pill status-open">Open</span>`;
}

function fmtDate(d) {
    if (!d) return '–';
    try { return new Date(d).toLocaleDateString('en-TT', { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch { return d; }
}

function showToast(msg) {
    const toast = document.getElementById('toastNotification');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-visible');
    setTimeout(() => toast.classList.remove('is-visible'), 3200);
}

// On load: restore any saved statuses from localStorage into allIncidents
function restoreLocalStatuses() {
    try {
        const saved = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}');
        Object.entries(saved).forEach(([id, data]) => {
            allIncidents.forEach(inc => {
                if ((String(inc.id) === String(id) || (inc.incidentId && String(inc.incidentId) === String(id))) && data && data.status) {
                    inc.status = data.status;
                }
            });
        });
    } catch (_) {}
}
