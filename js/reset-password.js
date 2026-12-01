// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Password Reset Portal Controller (js/reset-password.js)
// Extracted from inline HTML script for readability and maintainability.
// ─────────────────────────────────────────────────────────────────────────────
// Displays registration confirmation for password reset requests
function handleReset(e) {
    e.preventDefault();
    const alertBox = document.getElementById('resetAlert');
    alertBox.style.display = 'block';
    document.querySelector('.btn-reset-submit').textContent = 'Instructions Dispatched ✓';
    document.querySelector('.btn-reset-submit').disabled = true;
}
