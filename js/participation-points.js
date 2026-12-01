// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — PBIS Participation Points Controller (js/participation-points.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
let currentUser = null;
let myClasses = [];
let allStudents = [];
let activeClassId = null;

// ── Teacher Access Guard & Initial PBIS Load ──────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    currentUser = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    if (!currentUser) {
        window.location.href = 'login.html';
        return;
    }

    const role = (currentUser.role || '').toLowerCase();
    if (!role.includes('teacher')) {
        if (typeof redirectByRole === 'function') redirectByRole(currentUser);
        else window.location.href = 'dashboard.html';
        return;
    }

    const banner = document.getElementById('bannerSchoolName');
    if (banner) {
        banner.textContent = `${currentUser.schoolName || 'Port of Spain North Secondary'} • Participation & Engagement`;
    }

    try {
        const savedSearch = sessionStorage.getItem('sentinel_points_search');
        const searchEl = document.getElementById('pointsSearchInput');
        if (searchEl && savedSearch) searchEl.value = savedSearch;
    } catch (_) {}

    loadParticipationData();
    loadLiveParticipationData();
    if (typeof sentinelOnLiveSync === 'function') {
        sentinelOnLiveSync(loadLiveParticipationData);
    }
});

async function loadLiveParticipationData() {
    const teacherId = currentUser.id || 'usr_teacher_01';
    const schId = currentUser.schoolId || 'sch_001';
    const schName = currentUser.schoolName || '';
    try {
        const [stuRes, clsRes] = await Promise.all([
            fetch(`${SUPABASE_REST_URL}/students?select=*&order=name.asc`, {
                headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` }
            }),
            fetch(`${SUPABASE_REST_URL}/classes?select=*`, {
                headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${SUPABASE_ANON_KEY}` }
            }).catch(() => null)
        ]);

        let liveStudents = null;
        if (stuRes && stuRes.ok) {
            const raw = await stuRes.json();
            if (Array.isArray(raw) && raw.length > 0) {
                liveStudents = raw.map(st => ({
                    id: st.id,
                    studentId: st.student_number || st.id,
                    studentNumber: st.student_number || st.id,
                    name: st.name,
                    firstName: st.first_name,
                    lastName: st.last_name,
                    classId: st.class_id || null,
                    schoolId: st.school_id,
                    school: st.school,
                    district: st.district,
                    form: st.form,
                    triageLevel: st.triage_level,
                    incidentCount: st.incident_count,
                    attendance: st.attendance,
                    status: st.status
                })).filter(s =>
                    (s.schoolId || s.school_id) === schId ||
                    (schName && (s.school || '').toLowerCase().includes(schName.toLowerCase()))
                );
            }
        }

        if (clsRes && clsRes.ok) {
            const rawCls = await clsRes.json();
            if (Array.isArray(rawCls) && rawCls.length > 0) {
                const teacherClasses = rawCls.filter(c =>
                    (c.teacher_id || c.teacherId) === teacherId ||
                    (Array.isArray(currentUser.assignedClassIds) && currentUser.assignedClassIds.includes(c.id))
                ).map(c => ({
                    id: c.id,
                    label: c.label || c.form || c.id,
                    form: c.form || c.label || '',
                    teacherId: c.teacher_id || c.teacherId,
                    schoolId: c.school_id || c.schoolId
                }));
                if (teacherClasses.length > 0) {
                    myClasses = [{ id: '__all__', label: 'All Forms', form: '' }, ...teacherClasses];
                    if (!activeClassId || !myClasses.some(c => c.id === activeClassId)) {
                        activeClassId = myClasses[0].id;
                    }
                    renderClassTabs();
                }
            }
        }

        if (typeof window.sentinelFetchLiveStudents === 'function') {
            const mergedLive = await window.sentinelFetchLiveStudents(schId);
            if (Array.isArray(mergedLive) && mergedLive.length > 0) liveStudents = mergedLive;
        }

        if (liveStudents && liveStudents.length > 0) {
            const changed = typeof sentinelHasChanged !== 'function' || sentinelHasChanged('participation_page', {
                s: liveStudents.map(x => `${x.id}|${x.name}|${x.classId}|${x.form}`)
            });
            if (!changed) return;
            allStudents = liveStudents;
            renderPointsTable();
        }
    } catch (_) {}
}

function loadParticipationData() {
    const teacherId = currentUser.id || 'usr_teacher_01';
    const schId = currentUser.schoolId || 'sch_001';
    const schName = currentUser.schoolName || '';

    if (window.SENTINEL_SEED_DATA) {
        if (Array.isArray(window.SENTINEL_SEED_DATA.classes)) {
            myClasses = window.SENTINEL_SEED_DATA.classes.filter(c =>
                c.teacherId === teacherId ||
                (Array.isArray(currentUser.assignedClassIds) && currentUser.assignedClassIds.includes(c.id))
            );
        }

        if (myClasses.length === 0) {
            const fallbackLabels = Array.isArray(currentUser.assignedClassIds) && currentUser.assignedClassIds.length > 0
                ? currentUser.assignedClassIds
                : ['Form 1A', 'Form 2A'];

            myClasses = fallbackLabels.map((lbl, idx) => ({
                id: `cls_${idx + 1}`,
                label: lbl,
                form: lbl.includes('Form') ? lbl : `Form ${lbl}`
            }));
        }

        myClasses = [{ id: '__all__', label: 'All Forms', form: '' }, ...myClasses.filter(c => c.id !== '__all__')];

        if (Array.isArray(window.SENTINEL_SEED_DATA.students)) {
            allStudents = window.SENTINEL_SEED_DATA.students.filter(s =>
                (s.schoolId || s.school_id) === schId ||
                (schName && (s.school || '').toLowerCase().includes(schName.toLowerCase()))
            );
        }
    }

    renderClassTabs();

    if (myClasses.length > 0) {
        selectClass(myClasses[0].id);
    }
    renderPbisAuditLog();
}

function renderClassTabs() {
    const container = document.getElementById('classPillsGroup');
    if (!container) return;

    container.innerHTML = myClasses.map(c => `
        <button type="button" class="class-pill-btn ${c.id === activeClassId ? 'active' : ''}" onclick="selectClass('${c.id}')">
            ${c.label || c.id}
        </button>
    `).join('');
}

function selectClass(classId) {
    activeClassId = classId;
    const cls = myClasses.find(c => c.id === classId);
    if (!cls) return;

    document.querySelectorAll('.class-pill-btn').forEach(b => {
        b.classList.toggle('active', b.textContent.trim() === (cls.label || cls.id).trim());
    });

    renderPointsTable();
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const PBIS_MONTHLY_STUDENT_CAP = 50;
const PBIS_CATEGORY_CAPS = {
    'Active Class Discussion': 5,
    'Helpful Teamwork & Preparation': 10,
    'Exemplary Leadership & Focus': 15,
    'Peer Mentoring & Conflict Resolution': 20
};
const SUPABASE_REST_URL = "https://wrumedevccqkopguaxdi.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "sb_publishable_zpd_lzgRqghcN-0X7qw7SA_I2hAZHXH";

function getMonthlyAwardedTotal(studentId, referenceTime = Date.now()) {
    let total30d = 0;
    try {
        const logRaw = localStorage.getItem(`sentinel_points_log_${studentId}`);
        if (logRaw) {
            const log = JSON.parse(logRaw);
            if (Array.isArray(log)) {
                log.forEach(entry => {
                    if ((entry.reason || '').toLowerCase() === 'initial balance') return;
                    const ts = entry.timestamp ? new Date(entry.timestamp).getTime() : referenceTime;
                    if (referenceTime - ts <= MONTH_MS) {
                        total30d += Number(entry.amount) || 0;
                    }
                });
            }
        }
    } catch (_) {}
    return total30d;
}

function getPbisAuditLog() {
    try {
        const raw = localStorage.getItem('sentinel_pbis_audit_log');
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function savePbisAuditEntry(entry) {
    const list = getPbisAuditLog();
    list.unshift(entry);
    try {
        localStorage.setItem('sentinel_pbis_audit_log', JSON.stringify(list.slice(0, 100)));
    } catch (_) {}

    try {
        const payload = {
            id: entry.id,
            student_id: entry.studentId,
            student_name: entry.studentName,
            school_id: entry.schoolId || 'sch_001',
            category: entry.category,
            points: entry.points,
            monthly_cap: PBIS_MONTHLY_STUDENT_CAP,
            awarded_by_id: entry.awardedById || null,
            awarded_by_name: entry.awardedByName,
            awarded_by_role: entry.awardedByRole || 'Teacher',
            reason: entry.category,
            created_at: entry.timestamp
        };
        if (window.supabaseClient && typeof window.supabaseClient.from === 'function') {
            Promise.resolve(window.supabaseClient.from('pbis_rewards').upsert(payload)).catch(() => {});
        } else {
            fetch(`${SUPABASE_REST_URL}/pbis_rewards`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'resolution=merge-duplicates'
                },
                body: JSON.stringify(payload)
            }).catch(() => {});
        }
    } catch (_) {}
}

function getDefaultBasePoints(studentId) {
    let hash = 0;
    const str = String(studentId || 'stu');
    for (let i = 0; i < str.length; i++) {
        hash = (hash << 5) - hash + str.charCodeAt(i);
    }
    return Math.abs(hash % 20) + 5;
}

function getStudentPoints(studentId, referenceTime = Date.now()) {
    const basePts = getDefaultBasePoints(studentId);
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
                    // Decay by 50% for each full month (30 days) elapsed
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

    return basePts;
}

function setStudentPoints(studentId, pts, timestamp = Date.now()) {
    try {
        localStorage.setItem(`sentinel_points_${studentId}`, String(pts));
        localStorage.setItem(`sentinel_points_ts_${studentId}`, String(timestamp));
    } catch (_) {}
}

function awardPoints(studentId, amount, reason) {
    const now = Date.now();
    const student = allStudents.find(s => s.id === studentId);
    const sName = student ? (student.name || 'Student') : 'Student';

    const used30d = getMonthlyAwardedTotal(studentId, now);
    let finalAmount = amount;

    if (amount < 0) {
        const currentPts = getStudentPoints(studentId, now);
        if (currentPts <= 0) {
            showToast(`${sName} already has 0 participation points.`);
            return;
        }
        finalAmount = Math.max(-currentPts, amount);
    } else {
        const categoryCap = PBIS_CATEGORY_CAPS[reason] || 25;
        if (amount > categoryCap) {
            showToast(`Award capped: max +${categoryCap} pts per award for "${reason}".`);
            return;
        }

        const remainingCap = Math.max(0, PBIS_MONTHLY_STUDENT_CAP - used30d);
        if (remainingCap <= 0) {
            showToast(`Monthly PBIS cap (${PBIS_MONTHLY_STUDENT_CAP} pts / 30 days) reached for ${sName} to prevent points inflation.`);
            return;
        }

        finalAmount = Math.min(amount, remainingCap);
    }

    try {
        const logRaw = localStorage.getItem(`sentinel_points_log_${studentId}`);
        let log = [];
        if (logRaw) {
            log = JSON.parse(logRaw);
        } else {
            // Seed initial balance entry so existing points are preserved with current timestamp
            const existing = getStudentPoints(studentId, now);
            log = [{ amount: existing, reason: 'Initial Balance', timestamp: now }];
        }
        log.push({ amount: finalAmount, reason, timestamp: now });
        localStorage.setItem(`sentinel_points_log_${studentId}`, JSON.stringify(log));
    } catch (_) {}

    const updated = Math.max(0, getStudentPoints(studentId, now));
    setStudentPoints(studentId, updated, now);

    const newUsed30d = Math.max(0, used30d + finalAmount);
    savePbisAuditEntry({
        id: `pbis_${now}_${Math.random().toString(36).slice(2, 7)}`,
        studentId,
        studentName: sName,
        form: (student && student.form) || 'Form',
        schoolId: (currentUser && currentUser.schoolId) || 'sch_001',
        category: reason,
        points: finalAmount,
        awardedById: (currentUser && currentUser.id) || null,
        awardedByName: (currentUser && currentUser.name) || 'Teaching Staff',
        awardedByRole: (currentUser && currentUser.role) || 'Teacher',
        usedAfterAward: newUsed30d,
        timestamp: new Date(now).toISOString()
    });

    if (typeof sentinelBroadcastUpdate === 'function') {
        sentinelBroadcastUpdate('pbis_rewards', { studentId, amount: finalAmount });
    }

    if (finalAmount < 0) {
        showToast(`${finalAmount} point deducted from ${sName} (${updated} pts total).`);
    } else if (finalAmount < amount) {
        showToast(`Awarded +${finalAmount} pts (capped at 50-pt monthly limit) to ${sName}.`);
    } else {
        showToast(`+${finalAmount} points awarded to ${sName} for ${reason}!`);
    }
    renderPointsTable();
    renderPbisAuditLog();
}

function renderPbisAuditLog() {
    const auditBody = document.getElementById('pbisAuditLogBody');
    if (!auditBody) return;
    const entries = getPbisAuditLog();
    if (entries.length === 0) {
        auditBody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 1.75rem; color: #717682;">
                    No manual PBIS merit awards logged yet. Click +1, +2, or +5 above to record an audited reward.
                </td>
            </tr>
        `;
        return;
    }
    auditBody.innerHTML = entries.slice(0, 25).map(e => {
        const dt = e.timestamp ? new Date(e.timestamp).toLocaleString() : '—';
        const capText = `${e.usedAfterAward || e.points || 0} / ${PBIS_MONTHLY_STUDENT_CAP} pts`;
        return `
            <tr>
                <td style="font-size:0.82rem; color:#475569;">${dt}</td>
                <td>
                    <div class="student-name-text">${e.studentName || 'Student'}</div>
                    <div class="student-id-sub">${e.form || ''}</div>
                </td>
                <td style="font-weight:600; color:#1e293b;">${e.category || 'PBIS Merit'}</td>
                <td><span class="points-counter-badge" style="${(e.points || 0) < 0 ? 'color:#991b1b;' : ''}">${(e.points || 0) >= 0 ? '+' : ''}${e.points || 0} <small>pts</small></span></td>
                <td>
                    <div style="font-weight:700; color:#111111;">${e.awardedByName || 'Staff'}</div>
                    <div style="font-size:0.75rem; color:#64748b;">${e.awardedByRole || 'Teacher'}</div>
                </td>
                <td style="font-weight:700; color:${(e.usedAfterAward || 0) >= PBIS_MONTHLY_STUDENT_CAP ? '#b91c1c' : '#069494'};">${capText}</td>
            </tr>
        `;
    }).join('');
}

function filterPointsTable() {
    try {
        const el = document.getElementById('pointsSearchInput');
        if (el) sessionStorage.setItem('sentinel_points_search', el.value);
    } catch (_) {}
    renderPointsTable();
}

function renderPointsTable() {
    const tbody = document.getElementById('pointsTableBody');
    const enrolledEl = document.getElementById('classEnrolledCount');
    if (!tbody) return;

    const cls = myClasses.find(c => c.id === activeClassId);
    const searchEl = document.getElementById('pointsSearchInput');
    const query = (searchEl ? searchEl.value : '').toLowerCase().trim();

    let students = allStudents.filter(s => {
        if (!cls || cls.id === '__all__') return true;
        return !!(s.classId && s.classId.toLowerCase() === cls.id.toLowerCase());
    });

    if (query) {
        students = students.filter(s => {
            const name = (s.name || `${s.firstName || ''} ${s.lastName || ''}`).toLowerCase();
            const sid = (s.studentId || s.studentNumber || s.id || '').toLowerCase();
            const form = (s.form || '').toLowerCase();
            return name.includes(query) || sid.includes(query) || form.includes(query);
        });
    }

    if (!query && students.length === 0 && (!cls || cls.id === '__all__')) {
        students = allStudents;
    }

    if (enrolledEl) {
        enrolledEl.textContent = `${students.length} student${students.length !== 1 ? 's' : ''} in ${cls ? cls.label : 'Roster'}`;
    }

    // Calculate overall stats
    let totalPoints = 0;
    let topStudent = null;
    let topScore = -1;

    students.forEach(s => {
        const pts = getStudentPoints(s.id);
        totalPoints += pts;
        if (pts > topScore) {
            topScore = pts;
            topStudent = s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim();
        }
    });

    const statTotalEl = document.getElementById('statTotalPoints');
    const statTopEl = document.getElementById('statTopStudent');
    const statScoreEl = document.getElementById('statTopScore');
    const statEngEl = document.getElementById('statEngagementRate');
    const statEngSubEl = document.getElementById('statEngagementSub');
    const engagedCount = students.filter(s => getStudentPoints(s.id) > 0).length;
    const engagementPct = students.length > 0 ? Math.round((engagedCount / students.length) * 100) : 0;
    if (statTotalEl) statTotalEl.textContent = totalPoints;
    if (statTopEl) statTopEl.textContent = topStudent || '—';
    if (statScoreEl) statScoreEl.textContent = topScore > 0 ? `${topScore} points leader` : 'Leading classroom engagement';
    if (statEngEl) statEngEl.textContent = `${engagementPct}%`;
    if (statEngSubEl) statEngSubEl.textContent = `${engagedCount} of ${students.length} students with active PBIS merit`;

    tbody.innerHTML = students.map(s => {
        const sName = s.name || `${s.firstName || ''} ${s.lastName || ''}`.trim() || 'Student Record';
        const sId = s.studentId || s.studentNumber || s.id || 'STU-2026';
        const sForm = s.form || (cls ? cls.form : 'Form 1');
        const pts = getStudentPoints(s.id);
        const used30d = getMonthlyAwardedTotal(s.id);
        const isCapped = used30d >= PBIS_MONTHLY_STUDENT_CAP;

        let badgeHtml = '<span class="badge-achievement badge-starter">Emerging</span>';
        if (pts >= 25) badgeHtml = '<span class="badge-achievement badge-gold">Honor Role</span>';
        else if (pts >= 18) badgeHtml = '<span class="badge-achievement badge-silver">Contributor</span>';
        else if (pts >= 10) badgeHtml = '<span class="badge-achievement badge-bronze">Active</span>';

        return `
            <tr>
                <td>
                    <div class="student-name-text">${sName}</div>
                </td>
                <td>
                    <span class="student-id-sub">${sId}</span>
                </td>
                <td>
                    <span style="font-weight: 600; color: #111;">${sForm}</span>
                </td>
                <td>
                    <div class="points-counter-badge">
                        ${pts} <small>pts</small>
                    </div>
                    <div class="cap-usage-sub ${isCapped ? 'is-capped' : ''}">
                        30d Awards: ${used30d} / ${PBIS_MONTHLY_STUDENT_CAP} cap${isCapped ? ' (Maxed)' : ''}
                    </div>
                </td>
                <td>
                    ${badgeHtml}
                </td>
                <td style="text-align: right;">
                    <div style="display: flex; gap: 0.35rem; justify-content: flex-end;">
                        <button type="button" class="btn-award-pill" ${pts <= 0 ? 'disabled' : ''} onclick="awardPoints('${s.id}', -1, 'Point Deduction')" title="Decrease points by 1" style="border-color:#fca5a5; color:#991b1b; background:#fef2f2;">-1</button>
                        <button type="button" class="btn-award-pill" ${isCapped ? 'disabled' : ''} onclick="awardPoints('${s.id}', 1, 'Active Class Discussion')" title="Award +1 for class discussion (Cap: 5/award)">+1</button>
                        <button type="button" class="btn-award-pill" ${isCapped ? 'disabled' : ''} onclick="awardPoints('${s.id}', 2, 'Helpful Teamwork & Preparation')" title="Award +2 for teamwork (Cap: 10/award)">+2</button>
                        <button type="button" class="btn-award-pill btn-award-gold" ${isCapped ? 'disabled' : ''} onclick="awardPoints('${s.id}', 5, 'Exemplary Leadership & Focus')" title="Award +5 for leadership (Cap: 15/award)">+5</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function showToast(msg) {
    const toast = document.getElementById('toastNotification');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-visible');
    setTimeout(() => toast.classList.remove('is-visible'), 3200);
}
