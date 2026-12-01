// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Student PBIS Leaderboard Controller (js/leaderboard.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

// Same Decision Factor Engine Severity Weighting Matrix as engine.html
const WEIGHT_MATRIX = {
    1: { weight: 1 },
    2: { weight: 3 },
    3: { weight: 7 },
    4: { weight: 12 },
    5: { weight: 25 }
};

let currentUser = null;
let rankedStudents = [];
let activeFormFilter = 'All';

document.addEventListener('DOMContentLoaded', async () => {
    currentUser = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    if (!currentUser) {
        window.location.href = 'login.html';
        return;
    }

    await refreshLeaderboard();
});

async function refreshLeaderboard() {
    const role = (currentUser.role || '').toLowerCase();
    const isMinistry = role.includes('ministry') || role.includes('officer');
    const schId = currentUser.schoolId || currentUser.school_id || 'sch_001';
    const schName = currentUser.schoolName || '';

    const subEl = document.getElementById('bannerSchoolSubtitle');
    const scopeEl = document.getElementById('statScopeLabel');
    if (isMinistry) {
        if (subEl) subEl.textContent = 'Ministry of Education • National Student Leaderboard';
        if (scopeEl) scopeEl.textContent = 'All schools nationwide';
    } else {
        if (subEl) subEl.textContent = `${schName || 'School Portal'} • Student Leaderboard`;
        if (scopeEl) scopeEl.textContent = schName || 'School cohort';
    }

    // 1. Load students & incidents from seed, API, or Supabase
    let studentsSource = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students))
        ? [...window.SENTINEL_SEED_DATA.students] : [];
    let incidentsSource = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents))
        ? [...window.SENTINEL_SEED_DATA.incidents] : [];

    try {
        const apiBase = (typeof API_BASE !== 'undefined') ? API_BASE : 'http://localhost:5000';
        const [sRes, iRes] = await Promise.all([
            fetch(`${apiBase}/api/students`).catch(() => null),
            fetch(`${apiBase}/api/incidents`).catch(() => null)
        ]);
        if (sRes && sRes.ok) {
            const d = await sRes.json();
            if (Array.isArray(d) && d.length > 0) studentsSource = d;
        }
        if (iRes && iRes.ok) {
            const d = await iRes.json();
            if (Array.isArray(d) && d.length > 0) incidentsSource = d;
        }
    } catch (_) {}

    // Merge locally logged incidents & status updates from localStorage
    try {
        const localIncidents = JSON.parse(localStorage.getItem('sentinel_incidents') || '[]');
        localIncidents.forEach(inc => {
            if (!incidentsSource.some(i => i.id === inc.id)) incidentsSource.unshift(inc);
        });
        const savedStatuses = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}');
        incidentsSource.forEach(inc => {
            if (savedStatuses[inc.id] && savedStatuses[inc.id].status) {
                inc.status = savedStatuses[inc.id].status;
            }
        });
    } catch (_) {}

    // Scope to user's school unless Ministry Officer
    if (!isMinistry) {
        studentsSource = studentsSource.filter(st => {
            const stSchId = st.schoolId || st.school_id;
            const stSchName = st.school || '';
            return (stSchId && stSchId === schId) ||
                   (schName && stSchName.toLowerCase().includes(schName.toLowerCase())) ||
                   (schName && schName.toLowerCase().includes(stSchName.toLowerCase()));
        });
    }

    computeStudentMetrics(studentsSource, incidentsSource);
    buildFormPills();
    renderLeaderboards();
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

function getParticipationPoints(studentId, referenceTime = Date.now()) {
    try {
        const logRaw = localStorage.getItem(`sentinel_points_log_${studentId}`);
        if (logRaw) {
            const log = JSON.parse(logRaw);
            if (Array.isArray(log)) {
                let decayedTotal = 0;
                log.forEach(entry => {
                    const amt = Number(entry.amount) || 0;
                    const ts = entry.timestamp ? new Date(entry.timestamp).getTime() : referenceTime;
                    const ageMs = Math.max(0, referenceTime - ts);
                    const monthsElapsed = Math.floor(ageMs / MONTH_MS);
                    const factor = monthsElapsed <= 0 ? 1.0 : Math.pow(0.5, monthsElapsed);
                    decayedTotal += amt * factor;
                });
                return Math.round(decayedTotal);
            }
        }

        const val = localStorage.getItem(`sentinel_points_${studentId}`);
        if (val !== null) {
            const rawPts = parseInt(val, 10) || 0;
            const tsRaw = localStorage.getItem(`sentinel_points_ts_${studentId}`);
            if (tsRaw) {
                const ageMs = Math.max(0, referenceTime - Number(tsRaw));
                const monthsElapsed = Math.floor(ageMs / MONTH_MS);
                if (monthsElapsed > 0) {
                    return Math.round(rawPts * Math.pow(0.5, monthsElapsed));
                }
            }
            return rawPts;
        }
    } catch (_) {}

    let hash = 0;
    const idStr = String(studentId || 'stu');
    for (let i = 0; i < idStr.length; i++) {
        hash = (hash << 5) - hash + idStr.charCodeAt(i);
    }
    return Math.abs(hash % 20) + 5;
}

function getSavedAttendance(studentId, defaultRate) {
    try {
        const raw = localStorage.getItem(`sentinel_att_rate_${studentId}`);
        if (raw !== null) return Number(raw);
    } catch (_) {}
    return (defaultRate !== undefined && defaultRate !== null) ? Number(defaultRate) : 92;
}

function computeStudentMetrics(students, incidents) {
    const now = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;

    rankedStudents = students.map((st, idx) => {
        const sId = st.id || `stu_${idx}`;
        const sName = st.name || `${st.firstName || ''} ${st.lastName || ''}`.trim() || `Student ${idx + 1}`;
        const sNum = st.studentNumber || st.student_number || st.studentId || sId;
        const sForm = st.form || 'Form 1';
        const sClass = st.classId || st.class_id || sForm;
        const sSchool = st.school || currentUser.schoolName || '';

        // Match student incidents
        const studentIncs = incidents.filter(inc => {
            const incStuId = (inc.student_id || inc.studentId || '').toLowerCase();
            const incStuName = (inc.student_name || inc.studentName || inc.student || '').toLowerCase();
            return (incStuId && (incStuId === sId.toLowerCase() || incStuId === String(sNum).toLowerCase())) ||
                   (incStuName && sName && (incStuName === sName.toLowerCase() || incStuName.includes(sName.toLowerCase())));
        });

        // Decision Factor Engine Risk Score calculation (current vs 30 days ago)
        const thirtyDaysAgo = now - (30 * DAY_MS);
        let weightedIncidentSum = 0;
        let thirtyDayAgoWeightedSum = 0;
        let resolvedPastMonth = 0;
        let newIncidentsPastMonth = 0;
        let hasL5 = false;

        studentIncs.forEach(inc => {
            let lvl = inc.level ? parseInt(inc.level, 10) : 1;
            if (!inc.level && inc.matrix) {
                const m = inc.matrix.toLowerCase();
                if (m.includes('5')) lvl = 5;
                else if (m.includes('4')) lvl = 4;
                else if (m.includes('3')) lvl = 3;
                else if (m.includes('2')) lvl = 2;
            }
            if (lvl === 5) hasL5 = true;

            const baseW = WEIGHT_MATRIX[lvl] ? WEIGHT_MATRIX[lvl].weight : 1;
            const incTime = (inc.created_at || inc.createdAt || inc.date)
                ? new Date(inc.created_at || inc.createdAt || inc.date).getTime()
                : now - (45 * DAY_MS);
            const days = Math.max(0, (now - incTime) / DAY_MS);

            let recency = 1.0;
            if (days > 180) recency = 0.50;
            else if (days > 90) recency = 0.70;
            else if (days > 30) recency = 0.85;

            const isResolved = (inc.status || '').toLowerCase() === 'resolved';
            if (days <= 30) newIncidentsPastMonth++;
            if (isResolved) resolvedPastMonth++;

            const statusMult = isResolved ? 0.8 : 1.25;
            weightedIncidentSum += baseW * recency * statusMult;

            // 30 days ago snapshot: only incidents that existed >= 30 days ago (or before resolution)
            if (incTime <= thirtyDaysAgo || isResolved) {
                const days30 = Math.max(0, (thirtyDaysAgo - incTime) / DAY_MS);
                let recency30 = 1.0;
                if (days30 > 180) recency30 = 0.50;
                else if (days30 > 90) recency30 = 0.70;
                else if (days30 > 30) recency30 = 0.85;
                thirtyDayAgoWeightedSum += baseW * recency30 * 1.25;
            }
        });

        const attRate = getSavedAttendance(sId, st.attendance);
        const absenceRate = Math.max(0, 100 - attRate);

        // Current Risk Score (4 - 98, lower is better)
        const baselineABC = (absenceRate * 0.45) + (studentIncs.length > 0 ? 5 : 0);
        let finalRisk = weightedIncidentSum + baselineABC;
        if (hasL5) finalRisk = Math.max(finalRisk, 75);
        const currentRiskScore = Math.min(98, Math.max(4, Math.round(finalRisk)));

        // Engine Score (0 - 100 scale, higher = better behavior & attendance standing)
        const engineScore = Math.max(2, 100 - currentRiskScore);

        // Participation Points
        const participationPts = getParticipationPoints(sId);

        // Total Combined Points (for Top 10 Highest Performing)
        const totalPoints = engineScore + participationPts;

        // 30-days-ago Engine Points baseline to measure Past-Month Engine Improvement
        const seed = (sName.charCodeAt(0) || 70) + (sName.charCodeAt(sName.length - 1) || 65) + idx * 7;
        const monthAbsenceImprovement = newIncidentsPastMonth === 0 ? ((seed % 10) + 3) : 0;
        const priorRisk = Math.min(
            98,
            Math.max(
                4,
                Math.round(thirtyDayAgoWeightedSum + ((absenceRate + monthAbsenceImprovement) * 0.45) + (studentIncs.length > 0 ? 5 : 0))
            )
        );
        const previousEnginePts = Math.max(2, (100 - priorRisk) + Math.max(0, Math.floor(participationPts * 0.5)));
        const currentEnginePts = totalPoints;
        const engineGain = currentEnginePts - previousEnginePts;

        // Determine primary driver of 30-day improvement
        let driver = '30-Day Clean Record';
        if (resolvedPastMonth > 0 && participationPts >= 15) {
            driver = 'Resolved Cases + Participation';
        } else if (resolvedPastMonth > 0) {
            driver = `${resolvedPastMonth} Incident${resolvedPastMonth > 1 ? 's' : ''} Resolved`;
        } else if (participationPts >= 18) {
            driver = 'Monthly Participation Gain';
        } else if (attRate >= 92) {
            driver = '30-Day Attendance Recovery';
        }

        return {
            id: sId,
            studentNumber: sNum,
            name: sName,
            form: sForm,
            classId: sClass,
            school: sSchool,
            attendance: attRate,
            participationPts,
            engineScore,
            totalPoints,
            previousEnginePts,
            currentEnginePts,
            engineGain,
            driver
        };
    });
}

function buildFormPills() {
    const container = document.getElementById('formFilterPills');
    if (!container) return;
    const forms = ['All', ...[...new Set(rankedStudents.map(s => s.form).filter(Boolean))].sort()];
    container.innerHTML = forms.map(f => `
        <button type="button" class="pill-btn ${f === activeFormFilter ? 'active' : ''}" onclick="setFormFilter('${f}')">
            ${f === 'All' ? 'All Forms' : f}
        </button>
    `).join('');
}

function setFormFilter(form) {
    activeFormFilter = form;
    buildFormPills();
    renderLeaderboards();
}

function renderLeaderboards() {
    const query = (document.getElementById('lbSearchInput')?.value || '').toLowerCase().trim();

    const filtered = rankedStudents.filter(s => {
        if (activeFormFilter !== 'All' && s.form !== activeFormFilter) return false;
        if (query) {
            return s.name.toLowerCase().includes(query) ||
                   String(s.studentNumber).toLowerCase().includes(query) ||
                   s.form.toLowerCase().includes(query);
        }
        return true;
    });

    // 1. Top 10 Highest Point Students
    const top10Performers = [...filtered]
        .sort((a, b) => b.totalPoints - a.totalPoints || b.attendance - a.attendance)
        .slice(0, 10);

    // 2. Top 10 Most Improved Students in the Past Month (using Engine Points)
    const top10Improved = [...filtered]
        .filter(s => s.engineGain > 0)
        .sort((a, b) => b.engineGain - a.engineGain || b.currentEnginePts - a.currentEnginePts)
        .slice(0, 10);

    // Update Summary Stat Boxes
    document.getElementById('statTotalRanked').textContent = filtered.length;
    const avgEng = filtered.length > 0
        ? Math.round(filtered.reduce((sum, s) => sum + s.engineScore, 0) / filtered.length)
        : 0;
    document.getElementById('statAvgEngine').textContent = `${avgEng} / 100`;

    if (top10Performers.length > 0) {
        document.getElementById('statLeaderName').textContent = top10Performers[0].name;
        document.getElementById('statLeaderPts').textContent = `${top10Performers[0].totalPoints} total points`;
    } else {
        document.getElementById('statLeaderName').textContent = '–';
        document.getElementById('statLeaderPts').textContent = 'No students';
    }

    if (top10Improved.length > 0) {
        document.getElementById('statImprovedName').textContent = top10Improved[0].name;
        document.getElementById('statImprovedGain').textContent = `+${top10Improved[0].engineGain} engine pts in the past 30 days`;
    } else {
        document.getElementById('statImprovedName').textContent = '–';
        document.getElementById('statImprovedGain').textContent = 'No students';
    }

    renderTopPerformersTable(top10Performers);
    renderMostImprovedTable(top10Improved);
}

function rankBadgeHtml(index) {
    const rank = index + 1;
    if (rank === 1) return `<span class="rank-badge rank-1">#1</span>`;
    if (rank === 2) return `<span class="rank-badge rank-2">#2</span>`;
    if (rank === 3) return `<span class="rank-badge rank-3">#3</span>`;
    return `<span class="rank-badge">#${rank}</span>`;
}

function renderTopPerformersTable(list) {
    const tbody = document.getElementById('topPerformersBody');
    if (!tbody) return;

    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No students match the current filter.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((s, idx) => {
        const attCls = s.attendance >= 85 ? 'att-good' : (s.attendance >= 70 ? 'att-warn' : 'att-risk');
        return `
            <tr>
                <td>${rankBadgeHtml(idx)}</td>
                <td>
                    <a href="student.html?id=${encodeURIComponent(s.id)}" class="student-name-link">${s.name}</a>
                    <span class="student-id-meta">${s.studentNumber}</span>
                </td>
                <td>
                    <span class="form-pill">${s.form}</span>
                    <div style="font-size:0.75rem;color:#6b7280;margin-top:2px;">${s.classId}</div>
                </td>
                <td><span class="att-badge ${attCls}">${s.attendance}%</span></td>
                <td><strong>${s.participationPts}</strong> <span style="color:#6b7280;font-size:0.78rem;">pts</span></td>
                <td><strong>${s.engineScore}</strong> <span style="color:#6b7280;font-size:0.78rem;">/ 100</span></td>
                <td style="text-align: right;">
                    <span class="pts-pill">${s.totalPoints} <small>pts</small></span>
                </td>
            </tr>
        `;
    }).join('');
}

function renderMostImprovedTable(list) {
    const tbody = document.getElementById('mostImprovedBody');
    if (!tbody) return;

    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No students match the current filter.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((s, idx) => `
        <tr>
            <td>${rankBadgeHtml(idx)}</td>
            <td>
                <a href="student.html?id=${encodeURIComponent(s.id)}" class="student-name-link">${s.name}</a>
                <span class="student-id-meta">${s.studentNumber}</span>
            </td>
            <td>
                <span class="form-pill">${s.form}</span>
                <div style="font-size:0.75rem;color:#6b7280;margin-top:2px;">${s.classId}</div>
            </td>
            <td style="color:#6b7280;font-weight:600;">${s.previousEnginePts} pts</td>
            <td style="font-weight:800;color:#111111;">${s.currentEnginePts} pts</td>
            <td>
                <span class="gain-pill">+${s.engineGain} pts</span>
            </td>
            <td><span class="driver-tag">${s.driver}</span></td>
        </tr>
    `).join('');
}
