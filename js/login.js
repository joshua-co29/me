// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Staff Login Portal Controller (js/login.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
// ── Staff Login Form Submission ─────────────────────────────────────────────
async function handleLogin(e) {
    e.preventDefault();
    const staffInput = document.getElementById('staffName').value.trim();
    const password = document.getElementById('password').value;
    const submitBtn = document.querySelector('.btn-continue-login');
    const alertBox = document.getElementById('loginAlert');

    if (!staffInput) return;

    alertBox.style.display = 'none';
    const originalBtnText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = 'Signing in…';

    try {
        const result = await performLogin(staffInput, password);
        submitBtn.innerHTML = 'Success! Redirecting…';
        redirectByRole(result.user);
    } catch (err) {
        alertBox.textContent = err.message || 'Could not sign in. Please verify your details.';
        alertBox.style.display = 'block';
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalBtnText;
    }
}

// Check server connectivity on page load
async function checkServer() {
    const dot = document.getElementById('serverDot');
    const txt = document.getElementById('serverStatusText');
    try {
        const ctrl = new AbortController();
        setTimeout(() => ctrl.abort(), 2500);
        const res = await fetch(`http://localhost:5000/api/health?_t=${Date.now()}`, {
            signal: ctrl.signal,
            cache: 'no-store',
            headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
            const ct = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
            if (ct.includes('application/json')) {
                const data = await res.json();
                if (data && data.status === 'online') {
                    dot.style.background = '#22c55e';
                    txt.textContent = 'Server connected · Ready to sign in';
                    txt.style.color = '#15803d';
                    return;
                }
            }
        }
        throw new Error('not ok');
    } catch {
        dot.style.background = '#ef4444';
        txt.style.color = '#991b1b';
        txt.textContent = 'Offline — open http://localhost:5000 first';
    }
}
checkServer();
setInterval(checkServer, 5000);
