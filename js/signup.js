// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Staff Access Request / Signup Controller (js/signup.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
// ── Staff Account Registration Handler ────────────────────────────────
async function handleSignup(e) {
    e.preventDefault();
    const fullName = document.getElementById('fullName').value.trim();
    const email = document.getElementById('email').value.trim();
    const role = document.getElementById('role').value;
    const password = document.getElementById('password').value;
    const submitBtn = document.querySelector('.btn-continue-signup');
    const alertBox = document.getElementById('signupAlert');

    if (!fullName || !email || !password || !role) return;

    alertBox.style.display = 'none';
    const originalBtnText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = 'Creating Account in Database...';

    try {
        const result = await performSignup(fullName, email, password, role);
        redirectByRole(result.user);
    } catch (err) {
        if (err.message && !err.message.includes('fetch')) {
            alertBox.textContent = err.message;
            alertBox.style.display = 'block';
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnText;
        } else {
            console.log('Server offline, saving locally:', fullName);
            const mockUser = { name: `${fullName} (${role})`, email, role };
            localStorage.setItem('sentinel_user', JSON.stringify(mockUser));
            redirectByRole(mockUser);
        }
    }
}
