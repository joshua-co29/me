// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Official Statement of Conduct & SSSD Case Dossier Generator
// Builds print-ready modal views and standalone PDF 1.4 exports.
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// Official Statement of Conduct & SSSD Referral Case Package Generator (PDF)
// ─────────────────────────────────────────────────────────────────────────────
(function () {
    const LEVEL_WEIGHTS = { 1: 1, 2: 3, 3: 7, 4: 12, 5: 25 };
    // Conduct/SSSD modal & print styles live in style/style.css

    function computeDecayedPBISPoints(studentId) {
        const HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;
        const now = Date.now();
        try {
            const rawLog = localStorage.getItem(`sentinel_points_log_${studentId}`);
            if (rawLog) {
                const entries = JSON.parse(rawLog);
                if (Array.isArray(entries) && entries.length > 0) {
                    const total = entries.reduce((sum, entry) => {
                        const ageMs = Math.max(0, now - Number(entry.timestamp || now));
                        const periods = Math.floor(ageMs / HALF_LIFE_MS);
                        return sum + (Number(entry.amount) || 0) * Math.pow(0.5, periods);
                    }, 0);
                    return Math.round(total);
                }
            }
            const legacy = localStorage.getItem(`sentinel_points_${studentId}`);
            if (legacy !== null) return parseInt(legacy, 10) || 0;
        } catch (_) {}
        return 0;
    }

    function formatConductIncidentDate(rawDate, createdAt) {
        if (rawDate && String(rawDate).trim()) return String(rawDate).trim();
        const dt = createdAt ? new Date(createdAt) : new Date();
        return (!isNaN(dt.getTime()) ? dt : new Date()).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    function resolveStudentContext(studentOrId) {
        const seedStudents = (typeof window !== 'undefined' && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.students)) ? window.SENTINEL_SEED_DATA.students : [];
        const localAll = (typeof window !== 'undefined' && Array.isArray(window.allStudents)) ? window.allStudents : [];
        const localEval = (typeof window !== 'undefined' && Array.isArray(window.evaluatedStudents)) ? window.evaluatedStudents : [];
        let student = null;
        let id = '';

        if (studentOrId && typeof studentOrId === 'object') {
            student = studentOrId;
            id = student.id || student.studentId || '';
        } else {
            id = String(studentOrId || '').trim();
            student = localEval.find(s => s.id === id || s.studentId === id) ||
                      localAll.find(s => s.id === id || s.studentId === id) ||
                      seedStudents.find(s => s.id === id || s.studentId === id || s.studentNumber === id);
        }

        if (!student) {
            student = { id: id || 'stu_unknown', name: 'Student Record', form: 'Form 3', school: 'Port of Spain North Secondary', district: 'Port of Spain & Environs District', attendance: 95 };
        }
        const rawId = student.id || id;
        const cleanName = (student.name || '').toLowerCase().trim();

        // Collect all incidents
        const seedInc = (typeof window !== 'undefined' && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.incidents)) ? window.SENTINEL_SEED_DATA.incidents : [];
        const memInc = (typeof window !== 'undefined' && Array.isArray(window.allIncidents)) ? window.allIncidents : [];
        let lsInc = [];
        let savedStatuses = {};
        try {
            lsInc = JSON.parse(localStorage.getItem('sentinel_incidents') || '[]');
            savedStatuses = JSON.parse(localStorage.getItem('sentinel_inc_statuses') || '{}');
        } catch (_) {}

        const combined = [...lsInc, ...memInc, ...seedInc];
        const seen = new Set();
        const studentIncidents = combined.filter(inc => {
            const key = inc.id || inc.incidentId;
            if (!key || seen.has(key)) return false;
            seen.add(key);
            const idLow = String(inc.id || '').toLowerCase();
            const incStuId = (inc.studentId || '').toLowerCase();
            const incName = (inc.studentName || inc.student || '').toLowerCase().trim();
            if (idLow === 'inc_test_01' || idLow === 'inc_test_02' || idLow === 'inc_test_03' ||
                incStuId === 'stu_test_01' || incStuId === 'stu_1794342607079' ||
                incName === 'test student' || incName === 'automated test student' || incName === 'test' || incName === 'rarar') {
                return false;
            }
            return (rawId && incStuId === rawId.toLowerCase()) || (cleanName && incName === cleanName);
        }).map(inc => {
            const override = savedStatuses[inc.id || inc.incidentId] || savedStatuses[inc.incidentId];
            const status = (override && override.status) ? override.status : (inc.status || 'Open');
            const mStr = String(inc.matrix || '').toLowerCase();
            const lvl = parseInt(inc.level || (
                mStr.includes('5') ? 5 : mStr.includes('4') ? 4 : mStr.includes('3') ? 3 : mStr.includes('2') ? 2 : 1
            ), 10) || 1;
            const resolvedWeight = (inc.weight !== undefined && inc.weight !== null && !isNaN(Number(inc.weight)))
                ? Number(inc.weight)
                : (LEVEL_WEIGHTS[lvl] || 1);
            const resolvedDate = formatConductIncidentDate(inc.date, inc.createdAt || inc.created_at);
            return { ...inc, status, level: lvl, weight: resolvedWeight, date: resolvedDate };
        });

        // ABC Values
        const lsAtt = localStorage.getItem(`sentinel_att_rate_${rawId}`);
        const attRate = lsAtt !== null ? Number(lsAtt) : (student.attendance !== undefined && student.attendance !== null ? Number(student.attendance) : 95);
        const absenceRate = Math.max(0, 100 - attRate);
        const lsGpa = localStorage.getItem(`sentinel_gpa_${rawId}`);
        const defaultGpa = (student.gpa !== undefined && student.gpa !== null && !isNaN(parseFloat(student.gpa)))
            ? parseFloat(student.gpa)
            : Math.max(1.10, Math.min(3.95, 4.0 - (absenceRate * 0.03) - (studentIncidents.length * 0.25)));
        const gpa = lsGpa !== null ? parseFloat(lsGpa) : defaultGpa;
        const lsFail = localStorage.getItem(`sentinel_failures_${rawId}`);
        const courseFailures = lsFail !== null ? parseInt(lsFail, 10) : (student.courseFailures !== undefined && student.courseFailures !== null ? parseInt(student.courseFailures, 10) : (gpa < 1.8 ? 3 : gpa < 2.2 ? 1 : 0));
        const pbisPoints = student.participationPoints !== undefined ? student.participationPoints : computeDecayedPBISPoints(rawId);

        let weightedSum = 0;
        let hasL5 = false;
        studentIncidents.forEach(inc => {
            const w = (inc.weight !== undefined && inc.weight !== null && !isNaN(Number(inc.weight)))
                ? Number(inc.weight)
                : (LEVEL_WEIGHTS[inc.level] || 1);
            const isResolved = (inc.status || '').toLowerCase() === 'resolved';
            if (!isResolved && inc.level === 5) hasL5 = true;
            weightedSum += isResolved ? (w * 0.2) : w;
        });

        const attPenalty = absenceRate * 0.45;
        const behBase = studentIncidents.length > 0 ? 5 : 0;
        const coursePenalty = Math.max(0, (2.5 - gpa) * 8) + Math.min(20, courseFailures * 4);
        const pbisOffset = Math.min(25, pbisPoints * 0.4);
        let rawScore = weightedSum + attPenalty + behBase + coursePenalty - pbisOffset;
        if (hasL5) rawScore = Math.max(rawScore, 75);
        const riskScore = student.riskScore !== undefined ? student.riskScore : Math.min(98, Math.max(4, Math.round(rawScore)));

        let interventions = [];
        try {
            const lsIv = JSON.parse(localStorage.getItem('sentinel_interventions') || '[]');
            interventions = lsIv.filter(iv =>
                (rawId && iv.studentId === rawId) || (cleanName && (iv.studentName || '').toLowerCase().trim() === cleanName)
            );
        } catch (_) {}

        return {
            student,
            id: rawId,
            name: student.name,
            studentNumber: student.studentNumber || student.studentId || rawId,
            form: student.form || 'Form 3',
            school: student.school || 'Port of Spain North Secondary',
            district: student.district || 'Port of Spain & Environs District',
            attRate,
            gpa: Number(gpa).toFixed(2),
            courseFailures,
            pbisPoints,
            riskScore,
            weightedSum: Number((weightedSum + behBase).toFixed(1)),
            attPenalty: Number(attPenalty.toFixed(1)),
            coursePenalty: Number(coursePenalty.toFixed(1)),
            pbisOffset: Number(pbisOffset.toFixed(1)),
            hasL5,
            incidents: studentIncidents,
            interventions
        };
    }

    let _currentPdfCtx = null;
    let _currentPdfMode = 'conduct';

    /** Shared narrative builder for both the on-screen Conduct/SSSD modal and PDF generator. */
    function buildConductNarrativeContext(ctx, mode) {
        const isSSSD = mode === 'sssd';
        const todayStr = new Date().toLocaleDateString('en-TT', { day: '2-digit', month: 'long', year: 'numeric' });
        const docRef = `${isSSSD ? 'SSSD-REF' : 'MOE-SOC'}-${new Date().getFullYear()}-${String(ctx.id).replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '001'}`;
        const openCount = ctx.incidents.filter(i => (i.status || '').toLowerCase() !== 'resolved').length;
        const resolvedCount = ctx.incidents.filter(i => (i.status || '').toLowerCase() === 'resolved').length;
        const highestLvl = ctx.incidents.reduce((mx, i) => Math.max(mx, i.level || 1), 0);
        const isEscalating = Boolean((ctx.student && ctx.student.isEscalating) || (ctx.incidents.some(i => (i.level || 1) <= 2) && ctx.incidents.some(i => (i.level || 1) >= 3)) || (ctx.incidents.length >= 2 && highestLvl >= 3));
        const needsVocational = (parseFloat(ctx.gpa) < 2.0 || ctx.courseFailures >= 2) && ctx.incidents.length > 0;
        const needsMentoring = ctx.riskScore >= 25 || openCount >= 2;
        const tierLabel = (ctx.riskScore >= 50 || ctx.hasL5)
            ? 'Tier 3: Critical Intervention & SSSD Multidisciplinary Referral'
            : (ctx.riskScore >= 25 ? 'Tier 2: Moderate Monitoring / Guidance Conference' : 'Tier 1: Good Standing / Preventive Support');

        const pathwayNotes = [];
        if (isEscalating) pathwayNotes.push('An escalating behavioural pattern has been identified across the student incident history, warranting early restorative de escalation.');
        if (needsVocational) pathwayNotes.push('Because academic strain accompanies behavioural referrals, the student is recommended for a Vocational and Trade Course Pivot alongside Cooperative Learning placement.');
        if (needsMentoring) pathwayNotes.push('Placement in the structured 1 on 5 Mentoring Program is recommended to provide consistent adult and peer accountability.');
        const pathwayNarrative = pathwayNotes.length > 0
            ? pathwayNotes.join(' ')
            : 'Current indicators support routine preventive recognition and continued positive behavioural participation merits.';

        const standingSummary = ctx.incidents.length === 0 && ctx.attRate >= 85
            ? 'SATISFACTORY CONDUCT: No disciplinary infractions recorded during the evaluated period.'
            : (openCount === 0 && resolvedCount > 0
                ? 'REHABILITATED / RESOLVED STANDING: Past infractions have been formally resolved through guidance and restorative review.'
                : `ACTIVE CASE MONITORING (${openCount} Open Infractions): Student is currently placed under ${tierLabel}.`);

        const interventionNarrative = ctx.interventions.length > 0
            ? ctx.interventions.map(iv => `On ${(iv.createdAt || '').slice(0, 10) || todayStr}, a ${iv.type} session was facilitated by ${iv.counselorName || 'Guidance Officer'} with an outcome of "${iv.outcome || 'In Progress'}" (${iv.notes || 'routine clinical follow-up'}).`).join(' ')
            : `No prior clinical Guidance or SSSD intervention sessions have been logged in the registry for this student. Based on the current triage score of ${ctx.riskScore}/100, the recommended protocol is ${ctx.riskScore >= 50 ? 'an Immediate SSSD Intake Assessment' : 'a Routine Guidance Check-In'}.`;

        const user = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
        const issuerName = user ? `${user.name} (${user.role})` : 'Authorized School Administrator';
        const title = isSSSD ? 'SSSD Clinical Referral Case Package' : 'Official Statement of Conduct';
        const profilePara = `This ${title} is issued on ${todayStr} for ${ctx.name} (Student ID: ${ctx.studentNumber}), enrolled in ${ctx.form} at ${ctx.school} within the ${ctx.district}. Based on verified entries in the Sentinel Edu National Registry, the student holds a composite Decision Factor Triage score of ${ctx.riskScore} out of 100 (${ctx.riskScore >= 50 ? 'High Risk' : ctx.riskScore >= 25 ? 'Moderate Risk' : 'Low Risk'}) and is assigned to ${tierLabel}.`;
        const abcPara = `Across the evaluated ABC early-warning indicators, the student recorded an attendance rate of ${ctx.attRate}% (+${ctx.attPenalty} risk points), a cumulative total of ${ctx.incidents.length} behavioral incidents (${openCount} open, +${ctx.weightedSum} risk points), an academic GPA of ${ctx.gpa} with ${ctx.courseFailures} course failure(s) (+${ctx.coursePenalty} risk points), and ${ctx.pbisPoints} active PBIS positive merit points (-${ctx.pbisOffset} risk offset). ${standingSummary}`;

        return { isSSSD, todayStr, docRef, title, issuerName, pathwayNarrative, interventionNarrative, profilePara, abcPara };
    }

    function renderConductModalBody(ctx, mode) {
        const paper = document.getElementById('sentinelConductPaper');
        if (!paper || !ctx) return;
        const d = buildConductNarrativeContext(ctx, mode);

        const incidentRows = ctx.incidents.length > 0
            ? ctx.incidents.map(inc => `<tr><td>${formatConductIncidentDate(inc.date, inc.createdAt || inc.created_at)}</td><td>${inc.incidentId || inc.id}</td><td>Level ${inc.level} (Wt: ${inc.weight !== undefined ? inc.weight : (LEVEL_WEIGHTS[inc.level] || 1)})</td><td>${inc.description || inc.action || 'Disciplinary incident'}</td><td>${inc.action || 'Under Review'}</td><td>${inc.status}</td></tr>`).join('')
            : `<tr><td colspan="6" style="text-align:center; color:#000000; padding:10pt;">No disciplinary incidents on file under the National School Code of Conduct.</td></tr>`;

        paper.innerHTML = `
            <div class="conduct-letterhead">
                <div>
                    <div style="font-size:11pt; color:#000000;">Republic of Trinidad and Tobago, Ministry of Education</div>
                    <h1 class="conduct-h1">${d.title}</h1>
                    <div style="font-size:11pt; color:#000000;">${d.isSSSD ? 'Student Support Services Division (SSSD), Centralized Triage &amp; Case Dossier' : 'Certified Disciplinary &amp; Attendance Clearance Transcript'}</div>
                </div>
                <div style="text-align:right; font-size:11pt; line-height:1.45; color:#000000;">
                    <div>Ref No: ${d.docRef}</div><div>Issued: ${d.todayStr}</div><div>Prepared By: ${d.issuerName}</div>
                </div>
            </div>
            <h2 class="conduct-h2">1. Student Profile &amp; Conduct Determination</h2>
            <p class="conduct-para">${d.profilePara}</p>
            <p class="conduct-para">${d.abcPara}</p>
            <h2 class="conduct-h2">2. National School Code of Conduct Incident Log</h2>
            <table class="conduct-table">
                <thead><tr><th>Date</th><th>Incident ID</th><th>Severity Tier</th><th>Summary of Infraction</th><th>Disciplinary Action</th><th>Status</th></tr></thead>
                <tbody>${incidentRows}</tbody>
            </table>
            ${d.isSSSD ? `
                <h2 class="conduct-h2">3. Guidance, Clinical Intervention &amp; Governance Statement</h2>
                <p class="conduct-para">${d.interventionNarrative}</p>
                <p class="conduct-para">${d.pathwayNarrative}</p>
                <p class="conduct-para">Ministry Ethical Governance Notice: Algorithmic triage metrics are advisory decision support indicators only. Final clinical placement, student support services, and formal disciplinary determinations remain strictly under human Principal, Dean, and SSSD Officer oversight in accordance with the MOE National School Code of Conduct.</p>
            ` : `
                <h2 class="conduct-h2">3. Official Certification &amp; Recommended Support Pathway</h2>
                <p class="conduct-para">${d.pathwayNarrative}</p>
                <p class="conduct-para">This official Statement of Conduct certifies that the behavioral, attendance, academic, and positive merit records summarized above reflect the verified entries in the Sentinel Edu National Registry as of ${d.todayStr}. Any formal disciplinary sanctions or external referrals remain subject to Principal, Dean, or Guidance Officer review.</p>
            `}
            <div class="conduct-sig-grid">
                <div class="conduct-sig-line">Principal / Head of Institution<br>Signature &amp; Official Stamp</div>
                <div class="conduct-sig-line">Dean of Discipline / Guidance Officer<br>Reviewing Officer Signature</div>
                <div class="conduct-sig-line">Ministry / SSSD Verification Date<br>${d.todayStr}</div>
            </div>
        `;
    }

    function sanitizePdfText(str) {
        return String(str || '')
            .replace(/[\u2014\u2013\u2212\u2022]/g, '-')
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/[^\x20-\x7E]/g, ' ');
    }

    function escapePdfStr(str) {
        return sanitizePdfText(str)
            .replace(/\\/g, '\\\\')
            .replace(/\(/g, '\\(')
            .replace(/\)/g, '\\)');
    }

    function wrapPdfText(text, maxWidthPts, fontSizePts) {
        const avgCharW = fontSizePts * 0.48;
        const words = sanitizePdfText(text).trim().split(/\s+/).filter(Boolean);
        const lines = [];
        let current = '';
        for (const w of words) {
            const candidate = current ? `${current} ${w}` : w;
            if (candidate.length * avgCharW > maxWidthPts && current) {
                lines.push(current);
                current = w;
            } else {
                current = candidate;
            }
        }
        if (current) lines.push(current);
        return lines.length ? lines : [''];
    }

    /** Builds the Conduct / SSSD PDF Blob by reusing the unified PDF document writer. */
    function buildConductPdfBlob(ctx, mode) {
        const d = buildConductNarrativeContext(ctx, mode);
        const tableRows = ctx.incidents.length > 0
            ? ctx.incidents.map(inc => [
                formatConductIncidentDate(inc.date, inc.createdAt || inc.created_at),
                inc.incidentId || inc.id || '-',
                `Level ${inc.level} (Wt ${inc.weight !== undefined ? inc.weight : (LEVEL_WEIGHTS[inc.level] || 1)})`,
                inc.description || inc.action || 'Disciplinary incident',
                inc.action || 'Under Review',
                inc.status || 'Open'
            ])
            : [['-', '-', '-', 'No disciplinary incidents on file under the National School Code of Conduct.', '-', 'Clear']];

        const section3Blocks = d.isSSSD
            ? [
                { type: 'h2', text: '3. Guidance, Clinical Intervention & Governance Statement' },
                { type: 'p', text: d.interventionNarrative },
                { type: 'p', text: d.pathwayNarrative },
                { type: 'p', text: 'Ministry Ethical Governance Notice: Algorithmic triage metrics are advisory decision support indicators only. Final clinical placement, student support services, and formal disciplinary determinations remain strictly under human Principal, Dean, and SSSD Officer oversight in accordance with the MOE National School Code of Conduct.' }
            ]
            : [
                { type: 'h2', text: '3. Official Certification & Recommended Support Pathway' },
                { type: 'p', text: d.pathwayNarrative },
                { type: 'p', text: `This official Statement of Conduct certifies that the behavioral, attendance, academic, and positive merit records summarized above reflect the verified entries in the Sentinel Edu National Registry as of ${d.todayStr}. Any formal disciplinary sanctions or external referrals remain subject to Principal, Dean, or Guidance Officer review.` }
            ];

        return buildCustomDocumentPdfBlob({
            institutionLine: 'Republic of Trinidad and Tobago, Ministry of Education',
            title: d.title,
            metaLine: `Ref No: ${d.docRef}  |  Issued: ${d.todayStr}  |  Prepared By: ${d.issuerName}`,
            blocks: [
                { type: 'h2', text: '1. Student Profile & Conduct Determination' },
                { type: 'p', text: d.profilePara },
                { type: 'p', text: d.abcPara },
                { type: 'h2', text: '2. National School Code of Conduct Incident Log' },
                { type: 'table', headers: ['Date', 'Incident ID', 'Severity', 'Summary of Infraction', 'Action', 'Status'], colWidths: [58, 72, 72, 140, 102, 60], rows: tableRows },
                ...section3Blocks
            ],
            sigLabels: ['Principal / Head of Institution', 'Dean / Guidance Officer', `Verified: ${d.todayStr}`]
        });
    }

    function downloadConductPdfFile(ctx, mode) {
        if (!ctx) return;
        const blob = buildConductPdfBlob(ctx, mode);
        const safeName = String(ctx.name || 'Student').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
        const fileName = `${mode === 'sssd' ? 'SSSD_Referral' : 'Statement_of_Conduct'}_${safeName}.pdf`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function ensureConductModalElement() {
        let modal = document.getElementById('sentinelConductModal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'sentinelConductModal';
        modal.innerHTML = `
            <div class="conduct-toolbar">
                <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                    <button type="button" class="conduct-toolbar-btn" id="btnModeConduct">Statement of Conduct</button>
                    <button type="button" class="conduct-toolbar-btn" id="btnModeSSSD">SSSD Referral Case Package</button>
                </div>
                <div style="display:flex; gap:0.5rem;">
                    <button type="button" class="conduct-toolbar-btn is-print" id="btnDownloadConductPdf">
                        <img src="icons/download_24dp_E3E3E3_FILL0_wght400_GRAD0_opsz24.png" alt="Download" class="conduct-toolbar-icon">
                        <span>Download PDF</span>
                    </button>
                    <button type="button" class="conduct-toolbar-btn" id="btnPrintConductPdf">
                        <img src="icons/print_24dp_E3E3E3_FILL0_wght400_GRAD0_opsz24.png" alt="Print" class="conduct-toolbar-icon">
                        <span>Print</span>
                    </button>
                    <button type="button" class="conduct-toolbar-btn is-close" id="btnCloseConductModal" aria-label="Close">
                        <img src="icons/close_24dp_E3E3E3_FILL0_wght400_GRAD0_opsz24.png" alt="Close" class="conduct-toolbar-icon">
                        <span>Close</span>
                    </button>
                </div>
            </div>
            <div id="sentinelConductPaper"></div>
        `;
        document.body.appendChild(modal);

        document.getElementById('btnModeConduct').addEventListener('click', () => switchConductMode('conduct'));
        document.getElementById('btnModeSSSD').addEventListener('click', () => switchConductMode('sssd'));
        document.getElementById('btnDownloadConductPdf').addEventListener('click', () => downloadConductPdfFile(_currentPdfCtx, _currentPdfMode));
        document.getElementById('btnPrintConductPdf').addEventListener('click', () => {
            if (typeof window.focus === 'function') window.focus();
            if (typeof window.print === 'function') window.print();
        });
        document.getElementById('btnCloseConductModal').addEventListener('click', window.closeStatementOfConductModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) window.closeStatementOfConductModal();
        });
        return modal;
    }

    function switchConductMode(mode) {
        _currentPdfMode = mode === 'sssd' ? 'sssd' : 'conduct';
        const b1 = document.getElementById('btnModeConduct');
        const b2 = document.getElementById('btnModeSSSD');
        if (b1) b1.classList.toggle('is-active', _currentPdfMode === 'conduct');
        if (b2) b2.classList.toggle('is-active', _currentPdfMode === 'sssd');
        renderConductModalBody(_currentPdfCtx, _currentPdfMode);
    }

    window.openStatementOfConductModal = function (studentOrId, mode) {
        ensureConductModalElement();
        _currentPdfCtx = resolveStudentContext(studentOrId);
        switchConductMode(mode || 'conduct');
        const modal = document.getElementById('sentinelConductModal');
        if (modal) modal.classList.add('is-open');
        if (typeof document !== 'undefined' && document.body) document.body.classList.add('conduct-modal-open');
    };

    function buildCustomDocumentPdfBlob(docConfig) {
        const pageW = 612, pageH = 792, margin = 54;
        const contentW = pageW - margin * 2;
        const pages = [[]];
        let y = pageH - margin;

        function ensureSpace(needed) {
            if (y - needed < margin) {
                pages.push([]);
                y = pageH - margin;
            }
        }
        function emit(cmd) { pages[pages.length - 1].push(cmd); }

        function drawTextLine(text, x, yPos, fontSize, wordSpacing = 0) {
            emit(`BT /F1 ${fontSize} Tf ${wordSpacing.toFixed(2)} Tw 1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${escapePdfStr(text)}) Tj ET`);
        }

        function drawHeading1(text) {
            const lines = wrapPdfText(text, contentW, 20);
            lines.forEach(ln => {
                ensureSpace(26);
                drawTextLine(ln, margin, y, 20);
                y -= 24;
            });
        }

        function drawHeading2(text) {
            const lines = wrapPdfText(text, contentW, 16);
            y -= 6;
            lines.forEach(ln => {
                ensureSpace(22);
                drawTextLine(ln, margin, y, 16);
                y -= 18;
            });
        }

        function drawJustifiedParagraph(text) {
            const fontSize = 11;
            const lineH = 16;
            const lines = wrapPdfText(text, contentW, fontSize);
            lines.forEach((line, idx) => {
                ensureSpace(lineH);
                const isLast = idx === lines.length - 1;
                const spaces = (line.match(/ /g) || []).length;
                let tw = 0;
                if (!isLast && spaces > 0) {
                    const estWidth = line.length * (fontSize * 0.48);
                    const extra = Math.max(0, contentW - estWidth);
                    tw = Math.min(8, extra / spaces);
                }
                drawTextLine(line, margin, y, fontSize, tw);
                y -= lineH;
            });
            y -= 6;
        }

        // Letterhead
        drawTextLine(docConfig.institutionLine || 'Republic of Trinidad and Tobago, Ministry of Education', margin, y, 11);
        y -= 20;
        drawHeading1(docConfig.title || 'Sentinel Edu Official Document');
        if (docConfig.metaLine) {
            const metaLines = wrapPdfText(docConfig.metaLine, contentW, 11);
            metaLines.forEach(ln => {
                ensureSpace(15);
                drawTextLine(ln, margin, y, 11);
                y -= 14;
            });
        }
        y -= 10;

        // Content blocks (Heading 2, Justified Paragraph, or Single Black Table)
        (docConfig.blocks || []).forEach(block => {
            if (block.type === 'h2') {
                drawHeading2(block.text || '');
            } else if (block.type === 'p') {
                drawJustifiedParagraph(block.text || '');
            } else if (block.type === 'table') {
                const headers = block.headers || [];
                const rows = block.rows || [];
                const colWidths = block.colWidths || headers.map(() => Math.floor(contentW / Math.max(1, headers.length)));
                const drawRow = (cells) => {
                    const wrapped = cells.map((c, idx) => wrapPdfText(c, Math.max(20, (colWidths[idx] || 80) - 8), 10));
                    const maxLines = Math.max(...wrapped.map(w => w.length));
                    const rowH = maxLines * 13 + 8;
                    ensureSpace(rowH);
                    let x = margin;
                    emit(`0 0 0 RG 0.6 w`);
                    cells.forEach((_, idx) => {
                        const w = colWidths[idx] || 80;
                        emit(`${x.toFixed(2)} ${(y - rowH).toFixed(2)} ${w.toFixed(2)} ${rowH.toFixed(2)} re S`);
                        wrapped[idx].forEach((ln, li) => {
                            drawTextLine(ln, x + 4, y - 13 - li * 13, 10);
                        });
                        x += w;
                    });
                    y -= rowH;
                };
                if (headers.length) drawRow(headers);
                rows.forEach(drawRow);
                y -= 10;
            }
        });

        if (Array.isArray(docConfig.sigLabels) && docConfig.sigLabels.length > 0) {
            ensureSpace(48);
            y -= 18;
            const count = docConfig.sigLabels.length;
            const sigW = (contentW - 16 * (count - 1)) / count;
            docConfig.sigLabels.forEach((lbl, i) => {
                const sx = margin + i * (sigW + 16);
                emit(`0 0 0 RG 0.6 w ${sx.toFixed(2)} ${y.toFixed(2)} m ${(sx + sigW).toFixed(2)} ${y.toFixed(2)} l S`);
                drawTextLine(lbl, sx, y - 13, 10);
            });
        }

        const objs = [];
        const addObj = (body) => { objs.push(body); return objs.length; };
        const fontObjId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>');
        const pageIds = [];
        const pagesObjId = objs.length + 1;
        addObj('');

        pages.forEach(cmds => {
            const stream = cmds.join('\n');
            const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
            const pageId = addObj(`<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${fontObjId} 0 R >> >> /Contents ${contentId} 0 R >>`);
            pageIds.push(pageId);
        });
        objs[pagesObjId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
        const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);

        let pdf = '%PDF-1.4\n';
        const offsets = [0];
        objs.forEach((body, idx) => {
            offsets.push(pdf.length);
            pdf += `${idx + 1} 0 obj\n${body}\nendobj\n`;
        });
        const xrefPos = pdf.length;
        pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
        for (let i = 1; i < offsets.length; i++) {
            pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
        }
        pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
        return new Blob([pdf], { type: 'application/pdf' });
    }

    window.downloadCustomDocumentPdf = function (docConfig) {
        if (!docConfig) return;
        const blob = buildCustomDocumentPdfBlob(docConfig);
        const safeFile = String(docConfig.fileName || 'Sentinel_Document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = safeFile.endsWith('.pdf') ? safeFile : `${safeFile}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    window.closeStatementOfConductModal = function () {
        const modal = document.getElementById('sentinelConductModal');
        if (modal) modal.classList.remove('is-open');
        if (typeof document !== 'undefined' && document.body) document.body.classList.remove('conduct-modal-open');
    };
})();
