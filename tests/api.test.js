const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const PORT = 5055;
const BASE_URL = `http://localhost:${PORT}`;
let serverProc = null;

async function waitForServer(url, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const res = await fetch(`${url}/api/health`);
            if (res.ok) return await res.json();
        } catch (_) {}
        await new Promise(r => setTimeout(r, 200));
    }
    throw new Error(`Server did not become ready within ${timeoutMs}ms`);
}

test.before(async () => {
    serverProc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
        env: { ...process.env, PORT: String(PORT) },
        stdio: 'ignore'
    });
    await waitForServer(BASE_URL);
});

test.after(() => {
    if (serverProc && !serverProc.killed) {
        serverProc.kill('SIGTERM');
    }
});

test('1. Health Check (GET /api/health)', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'online');
    assert.ok(typeof body.studentCount === 'number');
});

test('2. Incident Logging Black-Box & RBAC (POST /api/incidents + DELETE cleanup)', async () => {
    // 2a. Missing studentName -> 400 Bad Request
    const badRes = await fetch(`${BASE_URL}/api/incidents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: 1, description: 'Missing student name' })
    });
    assert.equal(badRes.status, 400);

    // 2b. RBAC: Teacher attempting to log Level 3 -> 403 Forbidden
    const rbacRes = await fetch(`${BASE_URL}/api/incidents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            studentName: 'Test Student',
            level: 3,
            loggedByRole: 'Teacher'
        })
    });
    assert.equal(rbacRes.status, 403);

    // 2c. Valid incident logging -> 201 Created, PATCH status update -> 200, then cleanup via DELETE
    const okRes = await fetch(`${BASE_URL}/api/incidents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            studentName: 'Integration Test Student',
            schoolId: 'sch_001',
            level: 2,
            loggedByRole: 'Dean of Discipline',
            description: 'API integration test incident'
        })
    });
    assert.equal(okRes.status, 201);
    const created = await okRes.json();
    const createdId = created.id || (created.incident && created.incident.id);
    assert.ok(createdId, 'Expected created incident ID');

    const patchRes = await fetch(`${BASE_URL}/api/incidents/${createdId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Resolved' })
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.incident && patchBody.incident.status, 'Resolved');

    const getRes = await fetch(`${BASE_URL}/api/incidents`);
    assert.equal(getRes.status, 200);
    const allIncs = await getRes.json();
    const fetchedInc = allIncs.find(i => i.id === createdId);
    assert.ok(fetchedInc && fetchedInc.status === 'Resolved', 'GET /api/incidents must reflect PATCHed Resolved status');

    const delRes = await fetch(`${BASE_URL}/api/incidents/${createdId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
});

test('3. Bulk Attendance Ingestion (POST /api/attendance/bulk)', async () => {
    // 3a. Missing logs array -> 400
    const badRes = await fetch(`${BASE_URL}/api/attendance/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: 'stu_001' })
    });
    assert.equal(badRes.status, 400);

    // 3b. Valid bulk attendance payload -> 201
    const okRes = await fetch(`${BASE_URL}/api/attendance/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            studentId: 'stu_test_bulk',
            logs: [
                {
                    id: 'att_test_1',
                    studentId: 'stu_test_bulk',
                    date: '2026-11-17',
                    status: 'Present',
                    period: 'Full Day'
                },
                {
                    id: 'att_test_2',
                    studentId: 'stu_test_bulk',
                    date: '2026-11-18',
                    status: 'Absent',
                    period: 'Full Day'
                }
            ]
        })
    });
    assert.equal(okRes.status, 201);
    const body = await okRes.json();
    assert.equal(body.success, true);
    assert.equal(body.count, 2);
});

test('4. Batch Decision Factor Evaluation (GET /api/engine/students-evaluation)', async () => {
    const res = await fetch(`${BASE_URL}/api/engine/students-evaluation`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.evaluations));
    if (body.evaluations.length >= 2) {
        assert.ok(
            body.evaluations[0].evaluation.score >= body.evaluations[1].evaluation.score,
            'Expected evaluations sorted descending by risk score'
        );
    }
});

test('5. Live SSE Dashboard Stream (GET /api/events receives connected + live mutation push)', async () => {
    const controller = new AbortController();
    const res = await fetch(`${BASE_URL}/api/events`, { signal: controller.signal });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/event-stream/);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // Read initial "event: connected"
    while (!buffer.includes('event: connected')) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
    }
    assert.match(buffer, /event: connected/);

    // Trigger a live mutation (bulk attendance) and verify SSE pushes "attendance_logs"
    await fetch(`${BASE_URL}/api/attendance/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            studentId: 'stu_sse_test',
            logs: [{ id: 'att_sse_1', studentId: 'stu_sse_test', date: '2026-11-17', status: 'Present' }]
        })
    });

    while (!buffer.includes('attendance_logs')) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
    }
    assert.match(buffer, /attendance_logs/);
    controller.abort();
});

test('6. Legacy Redirect Routes return 302 to target dashboards', async () => {
    const expected = [
        ['/overview.html', '/dashboard.html'],
        ['/dean.html', '/dean-dashboard.html'],
        ['/analytics.html', '/dashboard.html#incident-records'],
        ['/ministry.html', '/dashboard.html'],
        ['/triage.html', '/dashboard.html']
    ];
    for (const [fromPath, toPath] of expected) {
        const res = await fetch(`${BASE_URL}${fromPath}`, { redirect: 'manual' });
        assert.equal(res.status, 302, `Expected 302 for ${fromPath}`);
        assert.equal(res.headers.get('location'), toPath);
    }
});

test('7. New Student sync persists without classId across school endpoints', async () => {
    const stuId = 'stu_sync_' + Date.now();
    try {
        const postRes = await fetch(`${BASE_URL}/api/students`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: stuId,
                name: 'Elena Maharaj',
                classId: null,
                form: 'Form 3',
                schoolId: 'sch_001'
            })
        });
        assert.equal(postRes.status, 201);
        const postBody = await postRes.json();
        assert.equal(postBody.success, true);
        assert.equal(postBody.student.id, stuId);

        const allRes = await fetch(`${BASE_URL}/api/students`);
        assert.equal(allRes.status, 200);
        const allStudents = await allRes.json();
        assert.ok(allStudents.some(s => s.id === stuId), 'GET /api/students must include newly added student');

        const schRes = await fetch(`${BASE_URL}/api/students/by-school/sch_001`);
        assert.equal(schRes.status, 200);
        const schStudents = await schRes.json();
        assert.ok(schStudents.some(s => s.id === stuId), 'GET /api/students/by-school/sch_001 must include newly added student');
    } finally {
        await fetch(`${BASE_URL}/api/students/${stuId}`, { method: 'DELETE' });
    }
});

test('8. Recent Incident sync returns newly logged incident newest-first', async () => {
    let incId = null;
    try {
        const postRes = await fetch(`${BASE_URL}/api/incidents`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                studentName: 'Elena Maharaj',
                form: 'Form 3',
                schoolId: 'sch_001',
                level: 2,
                loggedByRole: 'Dean of Discipline',
                action: 'Guidance Counseling Referral',
                description: 'Recent incident sync verification'
            })
        });
        assert.equal(postRes.status, 201);
        const postBody = await postRes.json();
        assert.equal(postBody.success, true);
        incId = postBody.incident.id;

        const allRes = await fetch(`${BASE_URL}/api/incidents`);
        assert.equal(allRes.status, 200);
        const allInc = await allRes.json();
        assert.ok(allInc.length > 0 && allInc[0].id === incId, 'GET /api/incidents must return newest incident at index 0');

        const schRes = await fetch(`${BASE_URL}/api/incidents/by-school/sch_001`);
        assert.equal(schRes.status, 200);
        const schInc = await schRes.json();
        assert.ok(schInc.length > 0 && schInc[0].id === incId, 'GET /api/incidents/by-school/sch_001 must return newest incident at index 0');
    } finally {
        if (incId) {
            await fetch(`${BASE_URL}/api/incidents/${incId}`, { method: 'DELETE' });
        }
    }
});

test('9. Ministry Cluster Alerts detect 3+ distinct student cohort spike in Form 5', async () => {
    const createdIds = [];
    try {
        const names = ['Cohort Student Alpha', 'Cohort Student Beta', 'Cohort Student Gamma'];
        for (const studentName of names) {
            const res = await fetch(`${BASE_URL}/api/incidents`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    studentName,
                    form: 'Form 5',
                    schoolId: 'sch_002',
                    level: 2,
                    loggedByRole: 'Dean of Discipline',
                    action: 'Parent Conference',
                    description: 'Cluster threshold integration check'
                })
            });
            assert.equal(res.status, 201);
            const body = await res.json();
            assert.equal(body.success, true);
            createdIds.push(body.incident.id);
        }

        const clusterRes = await fetch(`${BASE_URL}/api/alerts/clusters?schoolId=sch_002`);
        assert.equal(clusterRes.status, 200);
        const clusterBody = await clusterRes.json();
        assert.equal(clusterBody.success, true);
        assert.ok(Array.isArray(clusterBody.alerts));
        const matched = clusterBody.alerts.find(a => a.form === 'Form 5' && a.studentCount >= 3);
        assert.ok(matched, 'Expected cluster alert for sch_002 Form 5 with >= 3 distinct students');
        assert.ok(Array.isArray(matched.studentRecords), 'Expected studentRecords array on cluster alert');
        assert.equal(matched.studentRecords.length, 3, 'Cohort studentRecords should include only the 3 reported students');
        assert.ok(Array.isArray(matched.incidents) && matched.incidents.length >= 3, 'Expected associated incidents array on cluster alert');
        const cohortNamesLow = new Set(matched.studentRecords.map(sr => sr.name.toLowerCase()));
        for (const inc of matched.incidents) {
            assert.ok(cohortNamesLow.has(String(inc.studentName || '').toLowerCase()), 'Every incident in cohort alert must belong to one of the reported students');
        }
    } finally {
        for (const id of createdIds) {
            await fetch(`${BASE_URL}/api/incidents/${id}`, { method: 'DELETE' });
        }
    }
});

test('10. Resolution Effectiveness analytics returns sorted scored intervention metrics', async () => {
    const res = await fetch(`${BASE_URL}/api/analytics/resolution-effectiveness`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.methods));

    for (let i = 0; i < body.methods.length; i++) {
        const m = body.methods[i];
        assert.equal(typeof m.resolutionRate, 'number');
        assert.equal(typeof m.reoffenseRate30d, 'number');
        assert.equal(typeof m.avgRiskDrop, 'number');
        assert.equal(typeof m.effectivenessScore, 'number');
        if (i > 0) {
            assert.ok(
                body.methods[i - 1].effectivenessScore >= m.effectivenessScore,
                'methods array must be sorted descending by effectivenessScore'
            );
        }
    }
});
