// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Student Directory & Triage Registry Controller (js/students.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
let allStudents = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students))
    ? [...window.SENTINEL_SEED_DATA.students]
    : [];
let allIncidents = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents))
    ? [...window.SENTINEL_SEED_DATA.incidents]
    : [];
let allAttendanceLogs = [];
let allClasses = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.classes))
    ? [...window.SENTINEL_SEED_DATA.classes]
    : [];
let allSchools = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools))
    ? [...window.SENTINEL_SEED_DATA.schools]
    : [];
let allUsers = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.users))
    ? [...window.SENTINEL_SEED_DATA.users]
    : [];
let isMinistryUser = false;
let expandedStudentId = null;

const getApiUrl = window.sentinelGetApiUrl;

let isPrincipalUser = false;
let principalSchoolId = null;
let principalSchoolName = null;

// ACCESS GUARD: Ministry Officers and Principals
(function() {
    const userData = typeof getLoggedInUserData === 'function' ? getLoggedInUserData() : null;
    if (userData && userData.role) {
        const r = userData.role.toLowerCase();
        const canAccess = r.includes('ministry') || r.includes('officer') || r.includes('principal');
        if (!canAccess) {
            window.location.replace(getDashboardUrl(userData));
            return;
        }
        isMinistryUser = r.includes('ministry') || r.includes('officer');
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
        }
    }
})();

const isExcludedTestStudent = window.sentinelIsTestStudent;
const isExcludedTestIncident = window.sentinelIsTestIncident;

function getSeedStudentsList() {
    const raw = (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students))
        ? window.SENTINEL_SEED_DATA.students
        : [];
    return raw.filter(s => !isExcludedTestStudent(s));
}

let lastMutationTime = 0;

document.addEventListener('DOMContentLoaded', () => {
    if (isPrincipalUser && principalSchoolId) {
        allStudents = allStudents.filter(s => {
            const sSchId = s.schoolId || s.school_id;
            const sSchName = s.school || '';
            return (sSchId && sSchId === principalSchoolId) ||
                   (principalSchoolName && sSchName.toLowerCase().includes(principalSchoolName.toLowerCase())) ||
                   (principalSchoolName && principalSchoolName.toLowerCase().includes(sSchName.toLowerCase()));
        });
        const h1 = document.querySelector('.page-header h1');
        if (h1) h1.textContent = `${principalSchoolName} – Students`;
        const p = document.querySelector('.page-header p');
        if (p) p.textContent = `Enrolled students at ${principalSchoolName}`;
        const distLbl = document.getElementById('filterDistrictLabel');
        const distSel = document.getElementById('filterDistrict');
        if (distLbl) distLbl.style.display = 'none';
        if (distSel) distSel.style.display = 'none';
    }
    try {
        const sQ = sessionStorage.getItem('sentinel_students_search');
        const sD = sessionStorage.getItem('sentinel_students_district');
        const sF = sessionStorage.getItem('sentinel_students_form');
        const sT = sessionStorage.getItem('sentinel_students_triage');
        if (sQ !== null && document.getElementById('searchStudent')) document.getElementById('searchStudent').value = sQ;
        if (sD !== null && document.getElementById('filterDistrict')) document.getElementById('filterDistrict').value = sD;
        if (sF !== null && document.getElementById('filterForm')) document.getElementById('filterForm').value = sF;
        if (sT !== null && document.getElementById('filterTriage')) document.getElementById('filterTriage').value = sT;
    } catch (_) {}
    renderStudentsTable(allStudents);
    updateStudentStats();
    loadStudentsData();
    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(() => {
            if (Date.now() - lastMutationTime < 3000) return;
            loadStudentsData();
        }, { intervalMs: 8000 });
    } else {
        window.addEventListener('focus', () => {
            if (Date.now() - lastMutationTime < 5000) return;
            loadStudentsData();
        });
    }
});

const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

async function fetchStudentsLive() {
    if (typeof window.sentinelFetchLiveStudents === 'function') {
        const merged = await window.sentinelFetchLiveStudents();
        if (Array.isArray(merged) && merged.length > 0) return merged;
    }
    return getSeedStudentsList();
}

async function fetchIncidentsLive() {
    let list = [];
    const endpoints = [
        (typeof window.sentinelGetApiUrl === 'function' ? window.sentinelGetApiUrl('/api/incidents') : '/api/incidents'),
        'http://localhost:5000/api/incidents'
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
                if (Array.isArray(raw) && raw.length > 0) list = raw;
            }
        } catch (_) {}
    }

    const recent = (typeof window.sentinelGetRecentIncidents === 'function') ? window.sentinelGetRecentIncidents() : [];
    const merged = [];
    const seen = new Set();
    // Live database records first so resolved/edited statuses are never shadowed by stale creation snapshots
    [...list, ...recent].forEach(i => {
        if (!i || isExcludedTestIncident(i)) return;
        const k = i.id || i.incidentId;
        if (k && seen.has(k)) return;
        if (k) seen.add(k);
        merged.push(i);
    });
    const withStatuses = (typeof window.sentinelApplyIncidentStatuses === 'function')
        ? window.sentinelApplyIncidentStatuses(merged)
        : merged;
    return (typeof window.sentinelSortIncidentsNewest === 'function') ? window.sentinelSortIncidentsNewest(withStatuses) : withStatuses;
}

async function fetchAttendanceLive() {
    // 1. Fetch directly from Supabase attendance_logs (paginated)
    try {
        const supaLogs = [];
        let offset = 0;
        const pageSize = 1000;
        while (true) {
            const res = await fetch(`${SUPABASE_REST_URL}/attendance_logs?select=*&order=date.asc&offset=${offset}&limit=${pageSize}`, {
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
                }
            });
            if (!res.ok) break;
            const rows = await res.json();
            if (!Array.isArray(rows) || rows.length === 0) break;
            rows.forEach(r => supaLogs.push({
                id: r.id,
                studentId: r.student_id || r.studentId,
                studentNumber: r.student_number || r.studentNumber,
                studentName: r.student_name || r.studentName,
                form: r.form,
                classId: r.class_id || r.classId,
                schoolId: r.school_id || r.schoolId,
                date: r.date,
                status: r.status,
                period: r.period || 'Full Day',
                remarks: r.remarks || ''
            }));
            if (rows.length < pageSize) break;
            offset += pageSize;
        }
        if (supaLogs.length > 0) return supaLogs;
    } catch (_) {}

    // 2. Fallback to backend API (which hydrates from Supabase)
    const endpoints = ['http://localhost:5000/api/attendance', '/api/attendance'];
    for (const ep of endpoints) {
        try {
            const res = await fetch(ep);
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data) && data.length > 0) {
                    return data;
                }
            }
        } catch (_) {}
    }
    return [];
}

async function loadStudentsData() {
    try {
        const [stus, incs, atts] = await Promise.all([
            fetchStudentsLive(),
            fetchIncidentsLive(),
            fetchAttendanceLive()
        ]);

        let loadedStudents = ((Array.isArray(stus) && stus.length > 0) ? stus : getSeedStudentsList()).filter(s => !isExcludedTestStudent(s));
        let loadedIncidents = (Array.isArray(incs) ? incs : []).filter(i => !isExcludedTestIncident(i));

        if (isPrincipalUser && principalSchoolId) {
            loadedStudents = loadedStudents.filter(s => {
                const sSchId = s.schoolId || s.school_id;
                const sSchName = s.school || '';
                return (sSchId && sSchId === principalSchoolId) ||
                       (principalSchoolName && sSchName.toLowerCase().includes(principalSchoolName.toLowerCase())) ||
                       (principalSchoolName && principalSchoolName.toLowerCase().includes(sSchName.toLowerCase()));
            });
            loadedIncidents = loadedIncidents.filter(inc => {
                const incSchId = inc.schoolId || inc.school_id;
                const incSchName = inc.school || '';
                return (incSchId && incSchId === principalSchoolId) ||
                       (principalSchoolName && incSchName.toLowerCase().includes(principalSchoolName.toLowerCase())) ||
                       (principalSchoolName && principalSchoolName.toLowerCase().includes(incSchName.toLowerCase()));
            });
        }

        const prevExpanded = expandedStudentId;
        const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('students_page', {
            s: loadedStudents.map(x => `${x.id}|${x.classId}|${x.form}|${x.attendance}|${x.triageLevel}|${x.incidentCount}|${x.gpa}|${x.courseFailures}|${x.name}`),
            i: loadedIncidents.map(x => `${x.id}|${x.status}|${x.matrix}|${x.weight}`),
            a: Array.isArray(atts) ? atts.length : 0
        });

        allStudents = loadedStudents;
        allIncidents = loadedIncidents;
        if (Array.isArray(atts) && atts.length > 0) {
            allAttendanceLogs = atts;
        }

        if (!changed) return;

        if (typeof filterStudents === 'function') {
            filterStudents();
        } else {
            renderStudentsTable(allStudents);
        }
        updateStudentStats();
        if (prevExpanded && document.getElementById(`stu-row-${prevExpanded}`)) {
            expandedStudentId = null;
            toggleStudentDetail(prevExpanded);
        }
    } catch (err) {
        console.warn('Live students pull notice, falling back:', err);
        let fallback = getSeedStudentsList();
        if (isPrincipalUser && principalSchoolId) {
            fallback = fallback.filter(s => {
                const sSchId = s.schoolId || s.school_id;
                const sSchName = s.school || '';
                return (sSchId && sSchId === principalSchoolId) ||
                       (principalSchoolName && sSchName.toLowerCase().includes(principalSchoolName.toLowerCase())) ||
                       (principalSchoolName && principalSchoolName.toLowerCase().includes(sSchName.toLowerCase()));
            });
        }
        allStudents = fallback;
        renderStudentsTable(allStudents);
        updateStudentStats();
    }
}

function updateStudentStats() {
    const activeCount = allStudents.filter(s => (s.status || 'Active').toLowerCase() === 'active').length || allStudents.length;
    const openCount = allIncidents.filter(i => (i.status || '').toLowerCase() === 'open').length;
    const l3Count = allStudents.filter(s => parseInt(s.triageLevel) === 3).length;

    const elActive = document.getElementById('statActiveStudents');
    const elOpen = document.getElementById('statOpenCases');
    const elL3 = document.getElementById('statPriorityL3');

    if (elActive) elActive.textContent = activeCount.toLocaleString();
    if (elOpen) elOpen.textContent = openCount.toLocaleString();
    if (elL3) elL3.textContent = l3Count.toLocaleString();
}

function renderStudentsTable(students) {
    const tbody = document.getElementById('studentsBody');
    if (!tbody) return;

    if (!students || students.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: #717682; padding: 2rem;">No student records found.</td></tr>`;
        document.getElementById('recordCount').textContent = 'Showing 0 records';
        return;
    }

    tbody.innerHTML = students.map(s => {
        const idDisplay = s.studentId || s.id;
        const triageLvl = s.triageLevel !== undefined ? s.triageLevel : 0;
        const triageClass = `triage-${triageLvl}`;
        const triageText = triageLvl === 0 ? 'No Active Case' : `Level ${triageLvl}`;
        const incCount = s.incidentCount !== undefined ? s.incidentCount : 0;
        const lastRev = s.lastReview || 'Oct 2026';

        let actionHtml = `<button type="button" class="btn-view-student" onclick="toggleStudentDetail('${s.id}')">View</button>`;
        if (isMinistryUser) {
            actionHtml = `
                <div class="student-actions-cell">
                    <button type="button" class="btn-view-student" onclick="toggleStudentDetail('${s.id}')">View</button>
                    <button type="button" class="btn-stu-edit" onclick="openStudentModal('${s.id}')">Edit</button>
                    <button type="button" class="btn-stu-delete" onclick="deleteStudentFile('${s.id}', '${s.name.replace(/'/g, "\\'")}')">Delete</button>
                </div>
            `;
        }

        const baseForm = (typeof window.sentinelNormalizeForm === 'function')
            ? window.sentinelNormalizeForm(s.form)
            : (s.form || '');

        return `
            <tr data-district="${s.district || ''}" data-form="${baseForm}" data-triage="${triageLvl}" id="stu-row-${s.id}">
                <td><span class="student-id-badge">${idDisplay}</span></td>
                <td>
                    <div class="student-name">${s.name}</div>
                    <div class="student-form">${s.form || ''}</div>
                </td>
                <td>
                    <span class="school-name">${s.school || 'Unassigned School'}</span>
                    <span class="school-district">${s.district || ''}</span>
                </td>
                <td>${incCount}</td>
                <td><span class="triage-badge ${triageClass}">${triageText}</span></td>
                <td>${lastRev}</td>
                <td>${actionHtml}</td>
            </tr>
        `;
    }).join('');

    document.getElementById('recordCount').textContent = `Showing ${students.length} record${students.length !== 1 ? 's' : ''}`;
    if (typeof filterTable === 'function') {
        const hasFilter = (document.getElementById('searchStudent')?.value || '').trim() !== '' ||
                          (document.getElementById('filterDistrict')?.value || '') !== '' ||
                          (document.getElementById('filterForm')?.value || '') !== '' ||
                          (document.getElementById('filterTriage')?.value || '') !== '';
        if (hasFilter) filterTable(true);
    }
}

function toggleStudentDetail(id) {
    const existingDetail = document.getElementById(`detail-row-${id}`);
    if (existingDetail) {
        existingDetail.remove();
        if (expandedStudentId === id) {
            expandedStudentId = null;
            return;
        }
    }

    // Remove previous open detail row if different
    if (expandedStudentId) {
        const prev = document.getElementById(`detail-row-${expandedStudentId}`);
        if (prev) prev.remove();
    }

    const student = allStudents.find(s => s.id === id || s.studentId === id);
    if (!student) return;

    expandedStudentId = id;

    // Find incidents for this student
    const studentIncidents = (allIncidents || []).filter(inc => {
        const sName = (student.name || '').toLowerCase();
        const incStudent = (inc.studentName || inc.student || '').toLowerCase();
        const sId = (student.studentId || student.id || '').toLowerCase();
        const incStuId = (inc.studentId || '').toLowerCase();

        const matchId = incStuId && (incStuId === sId || incStuId === (student.id || '').toLowerCase());
        const matchName = incStudent && sName && (incStudent.includes(sName) || sName.includes(incStudent));
        return matchId || matchName;
    });

    const targetRow = document.getElementById(`stu-row-${id}`);
    if (!targetRow) return;

    const triageLvl = student.triageLevel !== undefined ? student.triageLevel : 0;
    const triageClass = `triage-${triageLvl}`;
    const triageText = triageLvl === 0 ? 'Level 0 (No Active Case)' : `Level ${triageLvl}`;
    const activeIncCount = student.incidentCount !== undefined ? student.incidentCount : studentIncidents.length;

    // Attendance rate calculation
    let attRate = student.attendance;
    if ((attRate === undefined || attRate === null) && Array.isArray(allAttendanceLogs) && allAttendanceLogs.length > 0) {
        const sId = (student.studentId || student.id || '').toLowerCase();
        const sName = (student.name || '').toLowerCase();
        const logs = allAttendanceLogs.filter(l => 
            (l.studentId && l.studentId.toLowerCase() === sId) ||
            (l.studentNumber && l.studentNumber.toLowerCase() === sId) ||
            (l.studentName && l.studentName.toLowerCase() === sName)
        );
        if (logs.length > 0) {
            const present = logs.filter(l => l.status === 'Present' || l.status === 'Late').length;
            attRate = Math.round((present / logs.length) * 100);
        }
    }
    if (attRate === undefined || attRate === null) attRate = 95;
    const lsAtt = localStorage.getItem(`sentinel_att_rate_${id}`);
    if (lsAtt !== null) attRate = parseInt(lsAtt, 10);
    const attColor = attRate >= 90 ? '#15803d' : attRate >= 80 ? '#b45309' : '#b91c1c';

    const lsGpa = localStorage.getItem(`sentinel_gpa_${id}`);
    const lsFail = localStorage.getItem(`sentinel_failures_${id}`);
    const baselineGpa = Math.max(1.10, Math.min(3.95, 4.0 - ((100 - attRate) * 0.03) - (studentIncidents.length * 0.25)));
    const effGpa = lsGpa !== null ? parseFloat(lsGpa) : (student.gpa !== undefined && student.gpa !== null ? Number(student.gpa) : Number(baselineGpa.toFixed(2)));
    const effFailures = lsFail !== null ? parseInt(lsFail, 10) : (student.courseFailures !== undefined && student.courseFailures !== null ? parseInt(student.courseFailures, 10) : (effGpa < 1.8 ? 3 : effGpa < 2.2 ? 1 : 0));
    const gpaColor = effGpa >= 2.5 ? '#15803d' : effGpa >= 2.0 ? '#b45309' : '#b91c1c';

    const detailHtml = `
        <tr class="student-detail-row" id="detail-row-${id}">
            <td colspan="7">
                <div class="student-detail-panel">
                    <div class="detail-header">
                        <div>
                            <h4>Student File: ${student.name}</h4>
                            <span style="font-size: 0.85rem; color: #717682;">
                                ID: <strong>${student.studentId || student.id}</strong> • Form: <strong>${student.form || 'N/A'}</strong> • Institution: <strong>${student.school || 'Unassigned School'}</strong>
                            </span>
                        </div>
                        <button type="button" class="btn-close-detail" onclick="toggleStudentDetail('${id}')">✕ Close</button>
                    </div>

                    <div class="detail-grid">
                        <div class="detail-field">
                            <span class="detail-field-label">Student ID</span>
                            <span class="detail-field-value student-id-badge">${student.studentId || student.id}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Full Name</span>
                            <span class="detail-field-value">${student.name}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Form / Grade</span>
                            <span class="detail-field-value">${student.form || 'N/A'}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Institution / School</span>
                            <span class="detail-field-value">${student.school || 'Unassigned School'}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Educational District</span>
                            <span class="detail-field-value">${student.district || 'Unassigned District'}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Assigned Class &amp; Teacher</span>
                            <span class="detail-field-value">${(() => {
                                const info = getClassAndTeacherInfo(student.classId);
                                return info ? `${info.label} (${info.teacherName})` : 'No Assigned Class';
                            })()}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Triage Level</span>
                            <span class="detail-field-value"><span class="triage-badge ${triageClass}">${triageText}</span></span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Active Incidents</span>
                            <span class="detail-field-value">${activeIncCount}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Attendance Rate</span>
                            <span class="detail-field-value" style="font-weight: 700; color: ${attColor}; font-size: 1.05rem;">${attRate}%</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Academic GPA (ABC "C")</span>
                            <span class="detail-field-value" style="font-weight: 700; color: ${gpaColor}; font-size: 1.05rem;">${effGpa.toFixed(2)}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Course Failures</span>
                            <span class="detail-field-value" style="font-weight: 700; color: ${effFailures > 0 ? '#b91c1c' : '#15803d'};">${effFailures}</span>
                        </div>
                        <div class="detail-field">
                            <span class="detail-field-label">Last Review Date</span>
                            <span class="detail-field-value">${student.lastReview || 'Oct 2026'}</span>
                        </div>
                    </div>

                    ${(() => {
                        const monthStats = getFiveMonthAttendanceSummary(student);
                        return `
                            <div style="margin-bottom: 1.25rem; padding: 0.9rem 1rem; background: #ffffff; border: 1px solid rgba(0,0,0,0.08);">
                                <div style="font-size: 0.74rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #4b5162; margin-bottom: 0.65rem;">
                                    Past 5 Months Attendance Record
                                </div>
                                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(115px, 1fr)); gap: 0.6rem;">
                                    ${monthStats.map(m => {
                                        const pctColor = m.total === 0 ? '#6b7280' : (m.pct >= 90 ? '#15803d' : m.pct >= 80 ? '#b45309' : '#b91c1c');
                                        return `
                                            <div style="padding: 0.55rem 0.7rem; background: #f9fafb; border: 1px solid rgba(0,0,0,0.08);">
                                                <div style="font-size: 0.74rem; font-weight: 700; color: #374151;">${m.label}</div>
                                                <div style="font-size: 1.05rem; font-weight: 800; color: ${pctColor}; margin: 0.15rem 0;">${m.total > 0 ? m.pct + '%' : '—'}</div>
                                                <div style="font-size: 0.72rem; color: #6b7280;">${m.total > 0 ? `${m.present}/${m.total} days` : 'No logs'}</div>
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    })()}

                    <div class="detail-incidents-section">
                        <h5>Disciplinary Incident History (${studentIncidents.length})</h5>
                        ${studentIncidents.length > 0 ? `
                            <div class="detail-incidents-list">
                                ${studentIncidents.map(inc => {
                                    const statusColor = (inc.status || '').toLowerCase() === 'resolved' ? '#15803d' :
                                                        (inc.status || '').toLowerCase() === 'escalated' ? '#b91c1c' : '#b45309';
                                    return `
                                        <div class="detail-incident-item">
                                            <span class="inc-id">${inc.incidentId || inc.id}</span>
                                            <span class="inc-date">${inc.date || 'Oct 2026'}</span>
                                            <span style="font-weight: 700; font-size: 0.8rem; text-transform: uppercase;">${inc.matrix || 'Level 1 Matrix'}</span>
                                            <span class="inc-desc">${inc.description || inc.action || 'Discipline incident record'}</span>
                                            <span style="font-weight: 600; font-size: 0.82rem; color: ${statusColor};">${inc.status || 'Open'}</span>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        ` : `
                            <p class="detail-no-incidents">No disciplinary incidents logged on file for this student.</p>
                        `}
                    </div>

                    <div class="detail-actions">
                        <button type="button" class="btn-detail-edit" onclick="openStudentModal('${id}')">Edit / Update Student File</button>
                        <button type="button" class="btn-detail-edit" style="background:#111111; color:#ffffff; border-color:#111111;" onclick="if (typeof openStatementOfConductModal === 'function') openStatementOfConductModal('${id}', 'conduct')">Statement of Conduct (PDF)</button>
                        <button type="button" class="btn-detail-edit" style="background:#7f1d1d; color:#ffffff; border-color:#7f1d1d;" onclick="if (typeof openStatementOfConductModal === 'function') openStatementOfConductModal('${id}', 'sssd')">SSSD Case Package</button>
                        ${isMinistryUser ? `<button type="button" class="btn-stu-delete" style="padding: 0.45rem 1rem; font-size: 0.85rem;" onclick="deleteStudentFile('${id}', '${student.name.replace(/'/g, "\\'")}')">Delete Student File</button>` : ''}
                        <button type="button" class="btn-modal-cancel" onclick="toggleStudentDetail('${id}')">Close</button>
                        <button type="button" class="btn-detail-edit" style="background:#ffffff; color:#111111; border-color:#111111;" onclick="openAssignClassModal('${id}')">Assigned Classes</button>
                    </div>
                </div>
            </td>
        </tr>
    `;

    targetRow.insertAdjacentHTML('afterend', detailHtml);
}

function resolveSchoolIdByName(schoolName) {
    const clean = (schoolName || '').trim().toLowerCase();
    if (!clean) return principalSchoolId || 'sch_001';
    const match = allSchools.find(s => (s.name || '').trim().toLowerCase() === clean)
        || allSchools.find(s => (s.name || '').toLowerCase().includes(clean) || clean.includes((s.name || '').toLowerCase()));
    return match ? match.id : (principalSchoolId || 'sch_001');
}

function getClassAndTeacherInfo(classId) {
    if (!classId) return null;
    const cls = allClasses.find(c => c.id === classId);
    if (!cls) return null;
    const teacher = allUsers.find(u => u.id === cls.teacherId);
    return {
        id: cls.id,
        label: cls.label || cls.form || cls.id,
        form: cls.form || '',
        schoolId: cls.schoolId,
        teacherId: cls.teacherId || '',
        teacherName: cls.teacherName || (teacher ? teacher.name : 'Unassigned Teacher')
    };
}

function openAssignClassModal(studentId) {
    const student = allStudents.find(s => s.id === studentId || s.studentId === studentId);
    if (!student) return;

    document.getElementById('assignClassStudentId').value = student.id;
    document.getElementById('assignClassTitle').textContent = `Assigned Classes — ${student.name}`;
    document.getElementById('assignClassSub').textContent = `${student.school || 'Unassigned School'} · Current Form: ${student.form || 'N/A'}`;

    const sel = document.getElementById('assignClassSelect');
    const schoolId = student.schoolId || resolveSchoolIdByName(student.school || '');
    let matchingClasses = allClasses.filter(c => !schoolId || c.schoolId === schoolId);
    if (matchingClasses.length === 0) matchingClasses = allClasses;

    sel.innerHTML = '<option value="">Select available class…</option>' + matchingClasses.map(c => {
        const teacher = allUsers.find(u => u.id === c.teacherId);
        const tName = c.teacherName || (teacher ? teacher.name : 'Unassigned Teacher');
        const label = c.label || c.form || c.id;
        const selected = (student.classId && student.classId === c.id) ? 'selected' : '';
        return `<option value="${c.id}" ${selected}>${label} (${c.form || 'General'}) — Teacher: ${tName}</option>`;
    }).join('');

    if (student.classId && matchingClasses.some(c => c.id === student.classId)) {
        sel.value = student.classId;
    }
    updateAssignClassTeacherNote(sel.value);
    document.getElementById('assignClassModal').classList.add('is-active');
}

function updateAssignClassTeacherNote(classId) {
    const noteEl = document.getElementById('assignClassTeacherNote');
    const info = getClassAndTeacherInfo(classId);
    if (noteEl) {
        noteEl.textContent = info
            ? `Teacher: ${info.teacherName} · Class: ${info.label} (${info.form})`
            : 'Select a class to view the teacher who teaches it.';
    }
}

function closeAssignClassModal() {
    document.getElementById('assignClassModal').classList.remove('is-active');
}

async function saveAssignedClass(e) {
    e.preventDefault();
    const studentId = document.getElementById('assignClassStudentId').value;
    const classId = document.getElementById('assignClassSelect').value;
    if (!studentId || !classId) return;

    const info = getClassAndTeacherInfo(classId);
    const idx = allStudents.findIndex(s => s.id === studentId || s.studentId === studentId);
    if (idx === -1) return;

    const newForm = (info && info.form) ? info.form : allStudents[idx].form;
    lastMutationTime = Date.now();
    allStudents[idx] = {
        ...allStudents[idx],
        classId,
        form: newForm
    };
    if (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) {
        const seedIdx = window.SENTINEL_SEED_DATA.students.findIndex(s => s.id === studentId || s.studentId === studentId);
        if (seedIdx !== -1) {
            window.SENTINEL_SEED_DATA.students[seedIdx] = {
                ...window.SENTINEL_SEED_DATA.students[seedIdx],
                classId,
                form: newForm
            };
        }
    }

    // Update Supabase
    try {
        await fetch(`${SUPABASE_REST_URL}/students?id=eq.${encodeURIComponent(studentId)}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ class_id: classId, form: newForm })
        });
    } catch (_) {}

    // Update backend API if running
    try {
        await fetch(getApiUrl(`/api/students/${studentId}`), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ classId, form: newForm })
        });
    } catch (_) {}

    const wasExpanded = (expandedStudentId === studentId);
    closeAssignClassModal();
    if (typeof filterStudents === 'function') {
        filterStudents();
    } else {
        renderStudentsTable(allStudents);
    }
    if (wasExpanded) {
        expandedStudentId = null;
        toggleStudentDetail(studentId);
    }
    if (typeof sentinelBroadcastUpdate === 'function') {
        sentinelBroadcastUpdate('students', { studentId, classId });
    }
    showToast(`✓ Assigned ${allStudents[idx].name} to ${info ? info.label : classId} (${info ? info.teacherName : 'Teacher'})`);
}

function getPast5MonthKeys() {
    const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const result = [];
    for (let offset = 4; offset >= 0; offset--) {
        const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        result.push({ ym, year: d.getFullYear(), month: d.getMonth() + 1, label: `${monthShort[d.getMonth()]} ${d.getFullYear()}` });
    }
    return result;
}

function generateFiveMonthAttendanceLogs(student, attRate) {
    const months = getPast5MonthKeys();
    const now = new Date();
    const schoolDates = [];
    months.forEach((m, mIdx) => {
        const isCurrentMonth = (mIdx === months.length - 1);
        const maxDay = isCurrentMonth ? Math.min(now.getDate(), 28) : 28;
        const collected = [];
        const d = new Date(m.year, m.month - 1, 1);
        while (d.getMonth() === m.month - 1 && d.getDate() <= maxDay) {
            const dow = d.getDay();
            if (dow !== 0 && dow !== 6) {
                collected.push(`${m.ym}-${String(d.getDate()).padStart(2, '0')}`);
            }
            d.setDate(d.getDate() + 1);
        }
        schoolDates.push(...(isCurrentMonth ? collected : collected.slice(0, 20)));
    });

    const totalDays = schoolDates.length || 1;
    const clampedRate = Math.max(0, Math.min(100, Number(attRate) || 0));
    const targetPresent = Math.round((clampedRate / 100) * totalDays);
    const absentNeeded = Math.max(0, totalDays - targetPresent);

    const absentIndices = new Set();
    for (let k = 0; k < absentNeeded; k++) {
        let slot = Math.floor(((k + 0.5) * totalDays) / absentNeeded) % totalDays;
        while (absentIndices.has(slot)) slot = (slot + 1) % totalDays;
        absentIndices.add(slot);
    }

    return schoolDates.map((dateStr, idx) => {
        const isAbsent = absentIndices.has(idx);
        const isLate = !isAbsent && (idx % 23 === 0) && clampedRate < 98;
        return {
            id: `att_${student.id}_${dateStr}`,
            studentId: student.id,
            studentNumber: student.studentNumber || student.studentId || student.id,
            studentName: student.name,
            form: student.form || 'General',
            classId: student.classId || 'cls_1A',
            schoolId: student.schoolId || 'sch_001',
            date: dateStr,
            status: isAbsent ? 'Absent' : (isLate ? 'Late' : 'Present'),
            period: 'Full Day',
            remarks: isAbsent ? 'Unexcused absence' : (isLate ? 'Arrived late' : 'Present on time')
        };
    });
}

async function saveStudentFiveMonthLogs(student, attRate) {
    const newLogs = generateFiveMonthAttendanceLogs(student, attRate);
    const sidLower = (student.id || '').toLowerCase();
    const snumLower = (student.studentNumber || student.studentId || '').toLowerCase();

    const keepLogs = (arr) => (arr || []).filter(l => {
        const lid = (l.studentId || '').toLowerCase();
        const lnum = (l.studentNumber || '').toLowerCase();
        return !(lid && (lid === sidLower || (snumLower && lid === snumLower))) &&
               !(lnum && (lnum === sidLower || (snumLower && lnum === snumLower)));
    });

    allAttendanceLogs = [...keepLogs(allAttendanceLogs), ...newLogs];

    // Sync directly to Supabase attendance_logs table (database-only, no local storage)
    try {
        await fetch(`${SUPABASE_REST_URL}/attendance_logs?student_id=eq.${encodeURIComponent(student.id)}`, {
            method: 'DELETE',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
            }
        });
        const rows = newLogs.map(l => ({
            id: l.id,
            student_id: l.studentId,
            student_number: l.studentNumber,
            student_name: l.studentName,
            form: l.form,
            class_id: l.classId,
            school_id: l.schoolId,
            date: l.date,
            status: l.status,
            period: l.period,
            remarks: l.remarks
        }));
        await fetch(`${SUPABASE_REST_URL}/attendance_logs`, {
            method: 'POST',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json',
                'Prefer': 'resolution=merge-duplicates,return=minimal'
            },
            body: JSON.stringify(rows)
        });
    } catch (_) {}

    // Also notify backend API if running
    fetch(getApiUrl('/api/attendance/bulk'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: student.id, logs: newLogs, replaceExisting: true })
    }).catch(() => {});
}

function getFiveMonthAttendanceSummary(student) {
    const months = getPast5MonthKeys();
    const sId = (student.id || '').toLowerCase();
    const sNum = (student.studentNumber || student.studentId || '').toLowerCase();
    const sName = (student.name || '').toLowerCase();
    const stuLogs = (allAttendanceLogs || []).filter(l =>
        (l.studentId && (l.studentId.toLowerCase() === sId || (sNum && l.studentId.toLowerCase() === sNum))) ||
        (l.studentNumber && (l.studentNumber.toLowerCase() === sId || (sNum && l.studentNumber.toLowerCase() === sNum))) ||
        (l.studentName && sName && l.studentName.toLowerCase() === sName)
    );
    return months.map(m => {
        const mLogs = stuLogs.filter(l => (l.date || '').startsWith(m.ym));
        const summaryRow = mLogs.find(l => l.status === 'Monthly Summary' && /^\d+\/\d+$/.test(l.period || ''));
        if (summaryRow) {
            const [pStr, tStr] = summaryRow.period.split('/');
            const present = parseInt(pStr, 10) || 0;
            const total = parseInt(tStr, 10) || 0;
            const pct = total > 0 ? Math.round((present / total) * 100) : 0;
            return { label: m.label, total, present, pct };
        }
        const total = mLogs.length;
        const present = mLogs.filter(l => l.status === 'Present' || l.status === 'Late').length;
        const pct = total > 0 ? Math.round((present / total) * 100) : 0;
        return { label: m.label, total, present, pct };
    });
}

function openAddStudentModal() {
    document.getElementById('editStudentId').value = '';
    document.getElementById('modalStudentTitle').textContent = 'Add New Student Record';
    document.getElementById('editStuName').value = '';
    const defaultSchool = (isPrincipalUser && principalSchoolName) ? principalSchoolName : 'Port of Spain North Secondary';
    document.getElementById('editStuSchool').value = defaultSchool;
    document.getElementById('editStuDistrict').value = 'St. George East District';
    document.getElementById('editStuForm').value = 'Form 1';
    document.getElementById('editStuTriage').value = '0';
    document.getElementById('editStuIncidents').value = '0';
    const attEl = document.getElementById('editStuAttendance');
    if (attEl) attEl.value = '95';
    const gpaEl = document.getElementById('editStuGPA');
    if (gpaEl) gpaEl.value = '3.00';
    const failEl = document.getElementById('editStuFailures');
    if (failEl) failEl.value = '0';
    document.getElementById('editStudentModal').classList.add('is-active');
}

function openStudentModal(id) {
    const student = allStudents.find(s => s.id === id || s.studentId === id);
    if (!student) return;

    document.getElementById('editStudentId').value = student.id;
    document.getElementById('modalStudentTitle').textContent = `Update Student File: ${student.name}`;
    document.getElementById('editStuName').value = student.name || '';
    document.getElementById('editStuForm').value = student.form || '';
    document.getElementById('editStuSchool').value = student.school || '';
    document.getElementById('editStuDistrict').value = student.district || '';
    document.getElementById('editStuTriage').value = String(student.triageLevel !== undefined ? student.triageLevel : 0);
    document.getElementById('editStuIncidents').value = student.incidentCount !== undefined ? student.incidentCount : 0;
    const lsAtt = localStorage.getItem(`sentinel_att_rate_${student.id}`);
    const effAtt = lsAtt !== null ? parseInt(lsAtt, 10) : (student.attendance !== undefined ? student.attendance : 95);
    const attEl = document.getElementById('editStuAttendance');
    if (attEl) attEl.value = effAtt;

    const lsGpa = localStorage.getItem(`sentinel_gpa_${student.id}`);
    const lsFail = localStorage.getItem(`sentinel_failures_${student.id}`);
    const baseGpa = Math.max(1.10, Math.min(3.95, 4.0 - ((100 - effAtt) * 0.03) - ((student.incidentCount || 0) * 0.25)));
    const effGpa = lsGpa !== null ? parseFloat(lsGpa) : (student.gpa !== undefined && student.gpa !== null ? Number(student.gpa) : Number(baseGpa.toFixed(2)));
    const effFail = lsFail !== null ? parseInt(lsFail, 10) : (student.courseFailures !== undefined && student.courseFailures !== null ? parseInt(student.courseFailures, 10) : (effGpa < 1.8 ? 3 : effGpa < 2.2 ? 1 : 0));

    const gpaEl = document.getElementById('editStuGPA');
    if (gpaEl) gpaEl.value = effGpa.toFixed(2);
    const failEl = document.getElementById('editStuFailures');
    if (failEl) failEl.value = String(effFail);

    document.getElementById('editStudentModal').classList.add('is-active');
}

function showStuFormError(msg) {
    const errBox = document.getElementById('stuFormError');
    if (errBox) {
        errBox.textContent = '⚠ ' + msg;
        errBox.style.display = 'block';
        errBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function clearStuFormError() {
    const errBox = document.getElementById('stuFormError');
    if (errBox) errBox.style.display = 'none';
}

function closeStudentModal() {
    clearStuFormError();
    document.getElementById('editStudentModal').classList.remove('is-active');
}

async function saveStudentUpdate(e) {
    e.preventDefault();
    clearStuFormError();

    const id = document.getElementById('editStudentId').value;
    const name = document.getElementById('editStuName').value.trim();
    const form = document.getElementById('editStuForm').value.trim();
    const school = document.getElementById('editStuSchool').value.trim();
    const district = document.getElementById('editStuDistrict').value.trim();
    const triageLevel = parseInt(document.getElementById('editStuTriage').value);
    const incidentCount = parseInt(document.getElementById('editStuIncidents').value);
    const attInput = document.getElementById('editStuAttendance');
    const attVal = attInput ? parseInt(attInput.value) : 95;
    const gpaInput = document.getElementById('editStuGPA');
    const gpaVal = gpaInput ? parseFloat(gpaInput.value) : 3.00;
    const failInput = document.getElementById('editStuFailures');
    const failuresVal = failInput ? parseInt(failInput.value) : 0;

    // ── VALIDATION 1: Full Name ──
    if (!name || name.length < 3) {
        showStuFormError('Full Name must be at least 3 characters long.');
        document.getElementById('editStuName').focus();
        return;
    }
    if (!/^[a-zA-Z\s\.\'\-]+$/.test(name)) {
        showStuFormError('Full Name contains invalid characters. Only letters, spaces, hyphens, and periods are allowed.');
        document.getElementById('editStuName').focus();
        return;
    }

    // ── VALIDATION 2: Form / Grade ──
    if (!form || form.length < 2) {
        showStuFormError('Please select or specify a valid Form / Grade (e.g. Form 3-A).');
        document.getElementById('editStuForm').focus();
        return;
    }

    // ── VALIDATION 3: Institution / School ──
    if (!school || school.length < 3) {
        showStuFormError('Please enter a valid institution or school name.');
        document.getElementById('editStuSchool').focus();
        return;
    }

    // ── VALIDATION 4: Educational District ──
    if (!district) {
        showStuFormError('Please select a Ministry Educational District.');
        document.getElementById('editStuDistrict').focus();
        return;
    }

    // ── VALIDATION 5: Attendance Rate Range ──
    if (isNaN(attVal) || attVal < 0 || attVal > 100) {
        showStuFormError('Attendance rate must be a valid number between 0% and 100%.');
        if (attInput) attInput.focus();
        return;
    }

    // ── VALIDATION 5b: Academic GPA & Course Failures (ABC "C" Factor) ──
    if (isNaN(gpaVal) || gpaVal < 0 || gpaVal > 4.0) {
        showStuFormError('Academic GPA must be between 0.00 and 4.00.');
        if (gpaInput) gpaInput.focus();
        return;
    }
    if (isNaN(failuresVal) || failuresVal < 0 || failuresVal > 15) {
        showStuFormError('Failed courses count must be between 0 and 15.');
        if (failInput) failInput.focus();
        return;
    }

    // ── VALIDATION 6: Active Incidents Count ──
    if (isNaN(incidentCount) || incidentCount < 0) {
        showStuFormError('Active incidents count cannot be negative.');
        document.getElementById('editStuIncidents').focus();
        return;
    }

    // ── VALIDATION 7: Duplicate Student Check (when adding new) ──
    if (!id) {
        const isDup = allStudents.some(s =>
            (s.name || '').trim().toLowerCase() === name.toLowerCase() &&
            (s.school || '').trim().toLowerCase() === school.toLowerCase()
        );
        if (isDup) {
            showStuFormError(`A student named "${name}" is already registered at ${school}. Please verify or append a middle initial.`);
            document.getElementById('editStuName').focus();
            return;
        }
    }

    const existingForClass = id ? allStudents.find(s => s.id === id) : null;
    const resolvedSchoolId = resolveSchoolIdByName(school);
    const classId = (existingForClass && existingForClass.classId) ? existingForClass.classId : null;

    // ── VALIDATION 8: Policy Consistency Warning ──
    if (attVal < 60 && triageLevel === 0) {
        _pendingPolicyPayload = { name, form, school, district, classId, triageLevel, incidentCount, attVal, gpaVal, failuresVal, id };
        const msgEl = document.getElementById('policyWarnMsg');
        if (msgEl) msgEl.textContent = `Attendance is flagged as critically low (${attVal}%). Under Ministry protocol, students below 60% attendance typically require at least Level 1 (Guidance Referral) review. Saving as Level 0 (No Active Case) may not reflect accurate risk status.`;
        const overlay = document.getElementById('policyWarnOverlay');
        if (overlay) overlay.style.display = 'flex';
        return;
    }

    await _commitStudentSave({ name, form, school, district, classId, triageLevel, incidentCount, attVal, gpaVal, failuresVal, id });
}

async function _commitStudentSave({ name, form, school, district, classId, triageLevel, incidentCount, attVal, gpaVal, failuresVal, id }) {
    const resolvedSchoolId = resolveSchoolIdByName(school);
    const payload = {
        name: name,
        form: form,
        school: school,
        schoolId: resolvedSchoolId,
        classId: classId || null,
        district: district,
        triageLevel: triageLevel,
        incidentCount: incidentCount,
        attendance: attVal,
        gpa: gpaVal !== undefined ? Number(gpaVal.toFixed(2)) : 3.00,
        courseFailures: failuresVal !== undefined ? failuresVal : 0
    };

    // CASE 1: ADDING A NEW STUDENT
    if (!id) {
        lastMutationTime = Date.now();
        const newId = 'stu_' + Date.now();
        const stuNumber = 'STU-2026-' + Math.floor(100 + Math.random() * 900);
        const newStudent = {
            id: newId,
            studentId: stuNumber,
            studentNumber: stuNumber,
            name: payload.name,
            firstName: payload.name.split(' ')[0],
            lastName: payload.name.split(' ').slice(1).join(' ') || '',
            classId: payload.classId,
            schoolId: payload.schoolId,
            school: payload.school,
            district: payload.district,
            form: payload.form,
            triageLevel: payload.triageLevel,
            incidentCount: payload.incidentCount,
            attendance: payload.attendance,
            gpa: payload.gpa,
            courseFailures: payload.courseFailures,
            status: 'Active',
            lastReview: 'Nov 2026'
        };
        try {
            localStorage.setItem(`sentinel_att_rate_${newId}`, String(payload.attendance));
            localStorage.setItem(`sentinel_gpa_${newId}`, payload.gpa.toFixed(2));
            localStorage.setItem(`sentinel_failures_${newId}`, String(payload.courseFailures));
        } catch (_) {}
        saveStudentFiveMonthLogs(newStudent, payload.attendance);

        // Add to local state & seed
        allStudents.unshift(newStudent);
        if (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) {
            window.SENTINEL_SEED_DATA.students.unshift(newStudent);
        }
        renderStudentsTable(allStudents);
        updateStudentStats();
        closeStudentModal();
        showToast(`✓ Added new student record for ${newStudent.name}`);

        // Insert into Supabase online database directly (using exact Supabase students schema)
        try {
            const supaRes = await fetch(`${SUPABASE_REST_URL}/students`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify({
                    id: newStudent.id,
                    student_number: newStudent.studentNumber,
                    name: newStudent.name,
                    first_name: newStudent.firstName,
                    last_name: newStudent.lastName,
                    class_id: newStudent.classId,
                    school_id: newStudent.schoolId,
                    form: newStudent.form,
                    triage_level: newStudent.triageLevel,
                    incident_count: newStudent.incidentCount,
                    attendance: newStudent.attendance,
                    status: newStudent.status
                })
            });
            if (!supaRes.ok) {
                const errTxt = await supaRes.text().catch(() => '');
                console.warn('Supabase online insert notice:', supaRes.status, errTxt);
            }
        } catch (supaErr) {
            console.warn('Supabase online insert notice:', supaErr);
        }

        // Persist new student to local cross-page buffer and broadcast live sync
        if (typeof window.sentinelCacheRecentStudent === 'function') window.sentinelCacheRecentStudent(newStudent);
        if (typeof window.sentinelBroadcastUpdate === 'function') window.sentinelBroadcastUpdate('students', { id: newStudent.id });

        // Always persist new student to local backend API (regardless of classId assignment)
        try {
            await fetch('/api/students', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newStudent)
            });
        } catch (_) {
            try {
                await fetch(getApiUrl('/api/students'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(newStudent)
                });
            } catch (_) {}
        }
        return;
    }

    // CASE 2: UPDATING AN EXISTING STUDENT
    // Always update local ABC overrides immediately so Decision Factor Engine reflects edits live
    try {
        localStorage.setItem(`sentinel_att_rate_${id}`, String(payload.attendance));
        localStorage.setItem(`sentinel_gpa_${id}`, payload.gpa.toFixed(2));
        localStorage.setItem(`sentinel_failures_${id}`, String(payload.courseFailures));
    } catch (_) {}
    const existingStuObj = allStudents.find(s => s.id === id) || { id, name: payload.name, form: payload.form, classId: payload.classId, schoolId: payload.schoolId };
    saveStudentFiveMonthLogs({ ...existingStuObj, ...payload, id }, payload.attendance);

    // Sync directly to Supabase online database
    try {
        const sRes = await fetch(`${SUPABASE_REST_URL}/students?id=eq.${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: payload.name,
                form: payload.form,
                class_id: payload.classId,
                school_id: payload.schoolId,
                triage_level: payload.triageLevel,
                incident_count: payload.incidentCount,
                attendance: payload.attendance
            })
        });
        if (!sRes.ok) {
            await fetch(`${SUPABASE_REST_URL}/students?id=eq.${encodeURIComponent(id)}`, {
                method: 'PATCH',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    name: payload.name,
                    form: payload.form,
                    class_id: payload.classId,
                    triage_level: payload.triageLevel,
                    incident_count: payload.incidentCount,
                    attendance: payload.attendance
                })
            });
        }
    } catch (_) {}

    try {
        let res;
        try {
            res = await fetch(`/api/students/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        } catch (_) {
            res = await fetch(getApiUrl(`/api/students/${id}`), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        }

        if (res && res.ok) {
            const data = await res.json();
            const idx = allStudents.findIndex(s => s.id === id);
            if (idx !== -1) {
                allStudents[idx] = { ...allStudents[idx], ...data.student };
            }
            renderStudentsTable(allStudents);
            updateStudentStats();
            closeStudentModal();
            showToast(`✓ Updated student file for ${payload.name}`);

            // If the detail panel was open, refresh it with new values
            if (expandedStudentId === id) {
                toggleStudentDetail(id);
            }
        } else {
            // Update local object so user gets immediate visual feedback even if offline
            const idx = allStudents.findIndex(s => s.id === id);
            if (idx !== -1) {
                allStudents[idx] = { ...allStudents[idx], ...payload };
                renderStudentsTable(allStudents);
                updateStudentStats();
                if (expandedStudentId === id) toggleStudentDetail(id);
            }
            closeStudentModal();
            showToast(`✓ Updated student file for ${payload.name}`);
        }
    } catch (err) {
        console.error('Error updating student file:', err);
        const idx = allStudents.findIndex(s => s.id === id);
        if (idx !== -1) {
            allStudents[idx] = { ...allStudents[idx], ...payload };
            renderStudentsTable(allStudents);
            updateStudentStats();
            if (expandedStudentId === id) toggleStudentDetail(id);
        }
        closeStudentModal();
        showToast(`✓ Updated student file for ${payload.name}`);
    }
}

// ── Custom Delete Confirmation & Undo State ─────────────────────────────
let _pendingDeleteId = null;
let _pendingDeleteName = null;
let _lastDeletedStudent = null;
let _pendingPolicyPayload = null;

function policyWarnCancel() {
    _pendingPolicyPayload = null;
    const overlay = document.getElementById('policyWarnOverlay');
    if (overlay) overlay.style.display = 'none';
    document.getElementById('editStuTriage').focus();
}

async function policyWarnProceed() {
    const overlay = document.getElementById('policyWarnOverlay');
    if (overlay) overlay.style.display = 'none';
    if (!_pendingPolicyPayload) return;
    const { name, form, school, district, triageLevel, incidentCount, attVal, id } = _pendingPolicyPayload;
    _pendingPolicyPayload = null;
    await _commitStudentSave({ name, form, school, district, triageLevel, incidentCount, attVal, id });
}

function showToast(msg) {
    const toast = document.getElementById('toastMsg');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3500);
}

function deleteStudentFile(id, name) {
    _pendingDeleteId = id;
    _pendingDeleteName = name;
    const msgEl = document.getElementById('deleteConfirmMsg');
    if (msgEl) {
        msgEl.textContent = `Permanently delete student file for ${name || 'this student'}? You can undo this action immediately after deleting.`;
    }
    const overlay = document.getElementById('deleteConfirmOverlay');
    if (overlay) overlay.style.display = 'flex';
}

function confirmDeleteCancel() {
    _pendingDeleteId = null;
    _pendingDeleteName = null;
    const overlay = document.getElementById('deleteConfirmOverlay');
    if (overlay) overlay.style.display = 'none';
}

async function confirmDeleteOk() {
    const overlay = document.getElementById('deleteConfirmOverlay');
    if (overlay) overlay.style.display = 'none';

    const id = _pendingDeleteId;
    const name = _pendingDeleteName;
    _pendingDeleteId = null;
    _pendingDeleteName = null;
    if (!id) return;

    lastMutationTime = Date.now();

    const student = allStudents.find(s => s.id === id || s.studentId === id);
    if (student) {
        _lastDeletedStudent = { ...student };
        const undoBtn = document.getElementById('btnUndoDelete');
        if (undoBtn) {
            undoBtn.style.display = 'inline-flex';
            const shortName = student.firstName || (student.name ? student.name.split(' ')[0] : 'Student');
            undoBtn.innerHTML = `<span style="font-size: 0.95rem;">↺</span> Undo Delete (${shortName})`;
        }
    }

    // 1. Immediately remove from DOM and local array for instant feedback
    if (expandedStudentId === id) {
        const detail = document.getElementById(`detail-row-${id}`);
        if (detail) detail.remove();
        expandedStudentId = null;
    }

    const targetRow = document.getElementById(`stu-row-${id}`);
    if (targetRow) targetRow.remove();

    allStudents = allStudents.filter(s => s.id !== id && s.studentId !== id && s.studentNumber !== id);
    if (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) {
        window.SENTINEL_SEED_DATA.students = window.SENTINEL_SEED_DATA.students.filter(s => s.id !== id && s.studentId !== id);
    }
    renderStudentsTable(allStudents);
    updateStudentStats();
    showToast(`🗑️ Deleted student file for ${name || 'student'}`);

    // 2. Permanently delete from Supabase Online Database
    try {
        await fetch(`${SUPABASE_REST_URL}/students?id=eq.${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
            }
        });

        if (student && student.studentNumber && student.studentNumber !== id) {
            await fetch(`${SUPABASE_REST_URL}/students?student_number=eq.${encodeURIComponent(student.studentNumber)}`, {
                method: 'DELETE',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
                }
            });
        }
    } catch (supaErr) {
        console.warn('Supabase online delete notice:', supaErr);
    }

    // 3. Delete from Local Backend API if active
    try {
        let res;
        try {
            res = await fetch(`/api/students/${encodeURIComponent(id)}`, { method: 'DELETE' });
        } catch (_) {
            res = await fetch(getApiUrl(`/api/students/${encodeURIComponent(id)}`), { method: 'DELETE' });
        }
    } catch (err) {
        console.warn('Backend delete notice:', err);
    }
}

async function undoLastDelete() {
    if (!_lastDeletedStudent) return;
    const restored = { ..._lastDeletedStudent };
    _lastDeletedStudent = null;

    lastMutationTime = Date.now();

    const undoBtn = document.getElementById('btnUndoDelete');
    if (undoBtn) undoBtn.style.display = 'none';

    // 1. Restore into local in-memory registry
    allStudents.unshift(restored);
    if (window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) {
        window.SENTINEL_SEED_DATA.students.unshift(restored);
    }
    renderStudentsTable(allStudents);
    updateStudentStats();
    showToast(`✓ Restored student file for ${restored.name}`);

    // 2. Restore to Supabase Online Database
    try {
        await fetch(`${SUPABASE_REST_URL}/students`, {
            method: 'POST',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
            },
            body: JSON.stringify({
                id: restored.id,
                student_number: restored.studentNumber || restored.studentId,
                name: restored.name,
                first_name: restored.firstName || (restored.name ? restored.name.split(' ')[0] : null),
                last_name: restored.lastName || (restored.name ? restored.name.split(' ').slice(1).join(' ') : null),
                class_id: restored.classId || 'cls_1A',
                school_id: restored.schoolId || 'sch_001',
                form: restored.form || 'General',
                triage_level: restored.triageLevel !== undefined ? restored.triageLevel : 0,
                incident_count: restored.incidentCount || 0,
                attendance: restored.attendance || 95,
                status: restored.status || 'Active'
            })
        });
    } catch (supaErr) {
        console.warn('Supabase online restore notice:', supaErr);
    }

    // 3. Restore to Local Backend API if active
    try {
        await fetch('/api/students', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(restored)
        });
    } catch (_) {
        try {
            await fetch(getApiUrl('/api/students'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(restored)
            });
        } catch (_) {}
    }
}

function filterTable(preserveExpanded = false) {
    if (!preserveExpanded && expandedStudentId) {
        const openDetail = document.getElementById(`detail-row-${expandedStudentId}`);
        if (openDetail) openDetail.remove();
        expandedStudentId = null;
    }

    const rawSearch = document.getElementById('searchStudent').value;
    const rawDistrict = document.getElementById('filterDistrict').value;
    const rawForm = document.getElementById('filterForm') ? document.getElementById('filterForm').value : '';
    const rawTriage = document.getElementById('filterTriage').value;
    try {
        sessionStorage.setItem('sentinel_students_search', rawSearch);
        sessionStorage.setItem('sentinel_students_district', rawDistrict);
        sessionStorage.setItem('sentinel_students_form', rawForm);
        sessionStorage.setItem('sentinel_students_triage', rawTriage);
    } catch (_) {}

    const searchVal = rawSearch.toLowerCase();
    const districtVal = rawDistrict.toLowerCase();
    const formVal = rawForm.toLowerCase();
    const triageVal = rawTriage;
    const rows = document.querySelectorAll('#studentsBody tr:not(.student-detail-row)');
    let visibleCount = 0;

    rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        const district = row.getAttribute('data-district') || '';
        const rowForm = (row.getAttribute('data-form') || '').toLowerCase();
        const triage = row.getAttribute('data-triage') || '';

        const matchSearch = !searchVal || text.includes(searchVal);
        const matchDistrict = !districtVal || district.toLowerCase() === districtVal;
        const matchForm = !formVal || rowForm === formVal || rowForm.startsWith(formVal);
        const matchTriage = !triageVal || triage === triageVal;

        if (matchSearch && matchDistrict && matchForm && matchTriage) {
            row.style.display = '';
            visibleCount++;
        } else {
            row.style.display = 'none';
        }
    });

    document.getElementById('recordCount').textContent = `Showing ${visibleCount} record${visibleCount !== 1 ? 's' : ''}`;
}

function resetFilters() {
    document.getElementById('searchStudent').value = '';
    document.getElementById('filterDistrict').value = '';
    if (document.getElementById('filterForm')) document.getElementById('filterForm').value = '';
    document.getElementById('filterTriage').value = '';
    try {
        sessionStorage.removeItem('sentinel_students_search');
        sessionStorage.removeItem('sentinel_students_district');
        sessionStorage.removeItem('sentinel_students_form');
        sessionStorage.removeItem('sentinel_students_triage');
    } catch (_) {}
    filterTable();
}
