// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Authentication, RBAC Routing & Global Header Controller
// Live sync helpers live in js/live-sync.js; PDF dossier builder in js/pdf-dossier.js.
// Always uses port 5000 when hosted separately; relative paths when served on 5000.
// ─────────────────────────────────────────────────────────────────────────────
const API_BASE = 'http://localhost:5000';

// Safe fallback stubs & dynamic script loader for pages referencing auth.js alone (e.g. engine.html)
if (typeof window !== 'undefined') {
    if (typeof window.sentinelGetApiUrl !== 'function') {
        window.sentinelGetApiUrl = function (pathStr) {
            if (window.location && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
                if (!window.location.port || window.location.port === '5000') return pathStr;
            }
            return `${API_BASE}${pathStr.startsWith('/') ? '' : '/'}${pathStr}`;
        };
    }
    if (typeof window.sentinelOnLiveSync !== 'function') {
        window._pendingLiveSyncCallbacks = window._pendingLiveSyncCallbacks || [];
        window.sentinelOnLiveSync = function (cb, opts) {
            if (typeof cb === 'function') window._pendingLiveSyncCallbacks.push([cb, opts]);
        };
    }
    if (typeof document !== 'undefined' && document.head && typeof document.createElement === 'function') {
        ['js/live-sync.js', 'js/pdf-dossier.js'].forEach(src => {
            if (!document.querySelector(`script[src*="${src}"]`)) {
                const s = document.createElement('script');
                s.src = src;
                document.head.appendChild(s);
            }
        });
    }
}

// Wipe any legacy local incident buffers so all pages pull strictly from the online database
try {
    localStorage.removeItem('sentinel_custom_incidents');
    localStorage.removeItem('sentinel_local_incidents');
} catch (_) {}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        updateHeaderAuthState();
        initDropdownListeners();
    });
} else {
    updateHeaderAuthState();
    initDropdownListeners();
}

function getLoggedInUser() {
    const raw = localStorage.getItem('sentinel_user');
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed.name || parsed;
    } catch {
        return raw;
    }
}

function getLoggedInUserData() {
    const raw = localStorage.getItem('sentinel_user');
    if (!raw) return null;
    try {
        let parsed = JSON.parse(raw);
        if (typeof parsed === 'string') {
            parsed = { name: parsed, role: inferRole(parsed), email: generateEmail(parsed) };
        }
        if (!parsed.role) parsed.role = inferRole(parsed.name);
        if (!parsed.email) parsed.email = generateEmail(parsed.name);
        if (!parsed.schoolId && !parsed.school_id) {
            const match = findLocalUser(parsed.email || parsed.name || parsed.id);
            if (match && (match.schoolId || match.school_id)) {
                parsed.schoolId = match.schoolId || match.school_id;
                parsed.schoolName = match.schoolName || parsed.schoolName;
            }
        }
        if (parsed.schoolId && !parsed.schoolName && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.schools)) {
            const sch = window.SENTINEL_SEED_DATA.schools.find(s => s.id === parsed.schoolId);
            if (sch) parsed.schoolName = sch.name;
        }
        return parsed;
    } catch {
        return { name: raw, role: inferRole(raw), email: generateEmail(raw) };
    }
}

function inferRole(nameStr) {
    if (!nameStr) return 'Teacher';
    const lower = nameStr.toLowerCase();
    if (lower.includes('dean')) return 'Dean of Discipline';
    if (lower.includes('counselor') || lower.includes('guidance')) return 'Guidance Counselor';
    if (lower.includes('principal')) return 'Principal';
    if (lower.includes('officer') || lower.includes('ministry') || lower.includes('ramjattan')) return 'Ministry Education Officer';
    if (lower.includes('social')) return 'School Social Worker';
    if (lower.includes('teacher') || lower.includes('educator')) return 'Teacher';
    return 'Teacher'; // Default fallback role
}

function generateEmail(nameStr) {
    if (!nameStr) return 'staff@moe.edu.tt';
    const clean = nameStr.toLowerCase().replace(/[^a-z0-9]/g, '.').replace(/\.+/g, '.');
    return `${clean}@moe.edu.tt`;
}

/**
 * Returns the role-specific dashboard URL for a given user object.
 */
function getDashboardUrl(user) {
    if (!user || !user.role) return 'dashboard.html';
    const r = user.role.toLowerCase();
    if (r.includes('teacher'))                            return 'teacher-dashboard.html';
    if (r.includes('dean'))                               return 'dean-dashboard.html';
    if (r.includes('counsel') || r.includes('guidance'))  return 'counselor-dashboard.html';
    if (r.includes('principal'))                          return 'principal-dashboard.html';
    if (r.includes('ministry') || r.includes('officer'))  return 'dashboard.html';
    return 'dashboard.html';
}

/**
 * Returns role-specific nav link items as an HTML string.
 * Profile is accessible exclusively through the user profile dropdown.
 */
function buildNavLinks(user) {
    const dashUrl = getDashboardUrl(user);
    const role = (user && user.role || '').toLowerCase();

    if (role.includes('teacher')) {
        return `
            <li><a href="${dashUrl}">My Dashboard</a></li>
            <li><a href="classes.html">Classes</a></li>
            <li><a href="participation-points.html">Participation Points</a></li>
            <li><a href="leaderboard.html">Leaderboard</a></li>`;
    }
    if (role.includes('dean')) {
        return `
            <li><a href="${dashUrl}">My Dashboard</a></li>
            <li><a href="${dashUrl}#incidents">Incident Reports</a></li>
            <li><a href="${dashUrl}#attendance">Attendance</a></li>
            <li><a href="${dashUrl}#students">Students</a></li>
            <li><a href="leaderboard.html">Leaderboard</a></li>
            <li><a href="engine.html">Engine</a></li>`;
    }
    if (role.includes('counsel') || role.includes('guidance')) {
        return `
            <li><a href="${dashUrl}">My Dashboard</a></li>
            <li><a href="${dashUrl}#welfare">Student Welfare</a></li>
            <li><a href="${dashUrl}#incidents">All Incidents</a></li>
            <li><a href="leaderboard.html">Leaderboard</a></li>
            <li><a href="engine.html">Engine</a></li>`;
    }
    if (role.includes('principal')) {
        return `
            <li><a href="${dashUrl}">My Dashboard</a></li>
            <li><a href="teachers.html">Teachers</a></li>
            <li><a href="students.html">Students</a></li>
            <li><a href="incidents.html">Incident Reports</a></li>
            <li><a href="leaderboard.html">Leaderboard</a></li>
            <li><a href="engine.html">Engine</a></li>`;
    }
    // Ministry / default
    return `
        <li><a href="${dashUrl}">Dashboard</a></li>
        <li><a href="students.html">Students</a></li>
        <li><a href="schools.html">Schools</a></li>
        <li><a href="teachers.html">Teachers</a></li>
        <li><a href="incidents.html">Incidents</a></li>
        <li><a href="leaderboard.html">Leaderboard</a></li>
        <li><a href="engine.html">Engine</a></li>`;
}

/**
 * Global helper to trigger the incident logging flow regardless of page
 */
function handleLogIncidentClick(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    const currentPath = window.location.pathname.split('/').pop();
    if (currentPath === 'incidents.html') {
        if (typeof toggleForm === 'function') {
            toggleForm();
            return;
        }
    }
    if (currentPath === 'dean-dashboard.html' || currentPath === 'dean.html') {
        if (typeof toggleDeanLogForm === 'function') {
            toggleDeanLogForm(true);
            return;
        }
    }
    const userData = (typeof getLoggedInUserData === 'function') ? getLoggedInUserData() : null;
    if (userData && (userData.role || '').toLowerCase().includes('dean')) {
        window.location.href = 'dean-dashboard.html?action=new#incidents';
        return;
    }
    window.location.href = 'incidents.html?action=new';
}

/**
 * Returns the "Log Incident" black header action button for all logged-in staff.
 */
function buildActionButton(user) {
    return `<button type="button" onclick="handleLogIncidentClick(event)" class="btn-enroll-header" style="background: #111111; color: #ffffff; border: none; cursor: pointer; font-family: inherit; font-size: 0.9rem; font-weight: 600; padding: 0.5rem 1.1rem; border-radius: 3px; display: inline-flex; align-items: center; gap: 0.4rem;">Log Incident</button>`;
}

function updateHeaderAuthState() {
    const userData = getLoggedInUserData();
    const navLinks = document.querySelector('.nav-links');
    const headerActions = document.querySelector('.header-actions');
    const brandLogos = document.querySelectorAll('.brand-logo');

    // Shrink logo to "SE." when logged in to preserve header space
    if (brandLogos.length > 0) {
        brandLogos.forEach(logo => {
            if (userData && userData.name) {
                logo.innerHTML = 'SE<span class="brand-dot"></span>';
                logo.setAttribute('title', 'Sentinel Edu');
            } else {
                logo.innerHTML = 'Sentinel Edu<span class="brand-dot"></span>';
            }
        });
    }

    if (!navLinks || !headerActions) return;

    if (userData && userData.name) {
        let cleanName = userData.name;
        let role = userData.role || 'Staff Member';
        let email = userData.email || generateEmail(cleanName);

        // Strip parenthetical role from name if present
        if (cleanName.includes('(') && cleanName.includes(')')) {
            const match = cleanName.match(/^(.*?)\s*\((.*?)\)$/);
            if (match) {
                cleanName = match[1].trim();
                if (!userData.role) role = match[2].trim();
            }
        }

        const dashUrl      = getDashboardUrl(userData);
        const actionButton = buildActionButton(userData);

        // 1. Role-specific navigation links
        navLinks.innerHTML = buildNavLinks(userData);

        // 2. Header Actions with Sync Badge, Role, and Dropdown Arrow
        headerActions.innerHTML = `
            <span id="sentinelSyncBadge" title="Local-First Offline & Sync Status" style="display:inline-flex; align-items:center; gap:0.35rem; margin-left:1rem; margin-right:0.35rem; font-size:0.74rem; font-weight:700; padding:0.28rem 0.6rem; border:1px solid #fecaca; background:#fef2f2; color:#991b1b; white-space:nowrap;">Offline</span>
            <div class="user-profile-menu-container" style="position: relative;">
                <button id="userProfileTrigger" onclick="toggleProfileDropdown(event)" aria-expanded="false" style="display: flex; align-items: center; gap: 0.65rem; background: none; border: none; cursor: pointer; padding: 0.35rem 0.6rem; border-radius: 4px; font-family: inherit; transition: background 0.2s ease;">
                    <span class="login-avatar" style="background: var(--accent-lilac); width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <svg viewBox="0 0 24 24" style="width: 15px; height: 15px; fill: #ffffff;">
                            <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                        </svg>
                    </span>
                    <div style="display: flex; align-items: baseline; gap: 0.5rem; text-align: left;">
                        <span style="font-weight: 700; font-size: 0.92rem; color: #111111; letter-spacing: -0.01em;">${cleanName}</span>
                        <span class="user-header-role" style="font-size: 0.8rem; color: #5e6472; font-weight: 500;">(${role})</span>
                    </div>
                    <svg class="dropdown-chevron-icon" viewBox="0 0 20 20" fill="currentColor" style="width: 16px; height: 16px; color: #4b5162; transition: transform 0.2s ease; margin-left: 0.2rem;">
                        <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
                    </svg>
                </button>

                <!-- Profile Dropdown Menu -->
                <div id="profileDropdownMenu" class="profile-dropdown-content" style="display: none; position: absolute; right: 0; top: calc(100% + 8px); width: 240px; background: #ffffff; border: 1px solid rgba(0, 0, 0, 0.1); box-shadow: 0 16px 32px rgba(0, 0, 0, 0.14); border-radius: 4px; z-index: 1200; overflow: hidden;">
                    <div style="padding: 0.9rem 1.1rem; border-bottom: 1px solid rgba(0, 0, 0, 0.07); background: #fafafa;">
                        <div style="font-weight: 700; font-size: 0.9rem; color: #111111;">${cleanName}</div>
                        <div style="font-size: 0.77rem; color: #6b7280; margin-top: 2px; word-break: break-all;">${email}</div>
                        <div style="margin-top: 6px;">
                            <span style="display: inline-block; padding: 2px 8px; background: #111111; color: #ffffff; font-size: 0.72rem; font-weight: 700; border-radius: 2px; text-transform: uppercase; letter-spacing: 0.03em;">${role}</span>
                        </div>
                    </div>
                    <div style="padding: 0.4rem 0;">
                        <a href="profile.html" style="display: flex; align-items: center; gap: 0.7rem; padding: 0.65rem 1.1rem; font-size: 0.88rem; color: #222222; text-decoration: none; transition: background 0.15s ease;" onmouseover="this.style.background='#f4f4f6'" onmouseout="this.style.background='transparent'">
                            <svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2;">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                            </svg>
                            <span>Profile</span>
                        </a>
                        <a href="${dashUrl}" style="display: flex; align-items: center; gap: 0.7rem; padding: 0.65rem 1.1rem; font-size: 0.88rem; color: #222222; text-decoration: none; transition: background 0.15s ease;" onmouseover="this.style.background='#f4f4f6'" onmouseout="this.style.background='transparent'">
                            <svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2;">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                            </svg>
                            <span>My Dashboard</span>
                        </a>
                        <div style="height: 1px; background: rgba(0, 0, 0, 0.07); margin: 0.4rem 0;"></div>
                        <button onclick="logoutUser()" style="width: 100%; display: flex; align-items: center; gap: 0.7rem; padding: 0.65rem 1.1rem; font-size: 0.88rem; color: #dc2626; background: none; border: none; cursor: pointer; text-align: left; font-family: inherit; transition: background 0.15s ease;" onmouseover="this.style.background='#fef2f2'" onmouseout="this.style.background='transparent'">
                            <svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2;">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                            </svg>
                            <span>Log Out</span>
                        </button>
                    </div>
                </div>
            </div>
            ${actionButton}
        `;
        if (typeof window !== 'undefined') {
            if (typeof window.updateSentinelSyncBadge === 'function') window.updateSentinelSyncBadge();
            if (typeof window.checkSentinelServerHealth === 'function') window.checkSentinelServerHealth();
        }
    } else if (navLinks) {
        // When not logged in, ensure Engine link is removed from the header
        navLinks.querySelectorAll('a[href*="engine.html"]').forEach(link => {
            const li = link.closest('li');
            if (li) li.remove();
            else link.remove();
        });
    }

    // Inject compact/mobile hamburger button once when header navigation is present
    const headerEl = document.querySelector('.site-header');
    if (headerEl && typeof document.createElement === 'function' && !document.getElementById('mobileNavToggleBtn')) {
        const toggleBtn = document.createElement('button');
        toggleBtn.id = 'mobileNavToggleBtn';
        toggleBtn.className = 'mobile-nav-toggle';
        toggleBtn.type = 'button';
        toggleBtn.setAttribute('aria-label', 'Toggle navigation menu');
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.innerHTML = '&#9776;';
        toggleBtn.setAttribute('onclick', 'toggleMobileNav(event)');
        headerActions.appendChild(toggleBtn);
    }
}

/** Toggles the responsive navigation drawer on tablet/mobile viewports (<= 960px). */
function toggleMobileNav(e) {
    if (e) e.stopPropagation();
    const headerEl = document.querySelector('.site-header');
    const btn = document.getElementById('mobileNavToggleBtn');
    if (!headerEl) return;
    const isOpen = headerEl.classList.toggle('mobile-nav-open');
    if (btn) btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

// Dropdown Toggle Logic
function toggleProfileDropdown(e) {
    if (e) e.stopPropagation();
    const menu = document.getElementById('profileDropdownMenu');
    const chevron = document.querySelector('.dropdown-chevron-icon');
    const trigger = document.getElementById('userProfileTrigger');

    if (!menu) return;

    const isVisible = menu.style.display === 'block';
    if (isVisible) {
        menu.style.display = 'none';
        if (chevron) chevron.style.transform = 'rotate(0deg)';
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
    } else {
        menu.style.display = 'block';
        if (chevron) chevron.style.transform = 'rotate(180deg)';
        if (trigger) trigger.setAttribute('aria-expanded', 'true');
    }
}

function initDropdownListeners() {
    document.addEventListener('click', (e) => {
        const container = document.querySelector('.user-profile-menu-container');
        const menu = document.getElementById('profileDropdownMenu');
        const chevron = document.querySelector('.dropdown-chevron-icon');
        const trigger = document.getElementById('userProfileTrigger');

        if (menu && container && !container.contains(e.target)) {
            menu.style.display = 'none';
            if (chevron) chevron.style.transform = 'rotate(0deg)';
            if (trigger) trigger.setAttribute('aria-expanded', 'false');
        }

        // Auto-close mobile nav drawer when clicking outside header or selecting a nav link
        const headerEl = document.querySelector('.site-header');
        const navBtn = document.getElementById('mobileNavToggleBtn');
        if (headerEl && headerEl.classList.contains('mobile-nav-open')) {
            if (!headerEl.contains(e.target) || (e.target && e.target.closest && e.target.closest('.nav-links a'))) {
                headerEl.classList.remove('mobile-nav-open');
                if (navBtn) navBtn.setAttribute('aria-expanded', 'false');
            }
        }

        // Smooth in-page anchor scrolling handler
        const anchor = e.target.closest('a');
        if (anchor) {
            const href = anchor.getAttribute('href');
            if (href && href.includes('#')) {
                const [targetPath, hash] = href.split('#');
                const currentPath = window.location.pathname.split('/').pop() || 'index.html';
                if ((!targetPath || targetPath === currentPath) && hash) {
                    const el = document.getElementById(hash);
                    if (el) {
                        e.preventDefault();
                        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        history.pushState(null, '', '#' + hash);
                    }
                }
            }
        }
    });
}

function logoutUser() {
    localStorage.removeItem('sentinel_user');
    window.location.href = 'index.html';
}

// ─────────────────────────────────────────────────────────────────────────────
// Local Database Seed Accounts (for offline fallback & instant demo switching)
// ─────────────────────────────────────────────────────────────────────────────
const LOCAL_DATABASE_USERS = [
    { id: "usr_ministry_01", name: "Dr. Shirley Ramjattan", email: "s.ramjattan@moe.gov.tt", role: "Ministry Education Officer", schoolId: null, schoolName: "Ministry of Education (National View)", assignedClassIds: [], coversForms: [], subjects: [] },
    { id: "usr_principal_01", name: "Mr. Glen Fitzwilliam", email: "g.fitzwilliam@posns.edu.tt", role: "Principal", schoolId: "sch_001", schoolName: "Port of Spain North Secondary", assignedClassIds: [], coversForms: [], subjects: [] },
    { id: "usr_principal_02", name: "Mrs. Carol Hosein", email: "c.hosein@sfet.edu.tt", role: "Principal", schoolId: "sch_002", schoolName: "San Fernando East Technical", assignedClassIds: [], coversForms: [], subjects: [] },
    { id: "usr_principal_03", name: "Ms. Anita Paul", email: "a.paul@aapc.edu.tt", role: "Principal", schoolId: "sch_003", schoolName: "Arima Anglican Primary", assignedClassIds: [], coversForms: [], subjects: [] },
    { id: "usr_dean_01", name: "Mr. Roland Mohammed", email: "r.mohammed@posns.edu.tt", role: "Dean of Discipline", deanCoverage: "All Forms", schoolId: "sch_001", schoolName: "Port of Spain North Secondary", coversForms: ["Form 1", "Form 2", "Form 3", "Form 4", "Form 5", "Lower 6", "Upper 6"], assignedClassIds: [], subjects: [] },
    { id: "usr_dean_02", name: "Mrs. Sandra Alleyne", email: "s.alleyne@posns.edu.tt", role: "Dean of Discipline", deanCoverage: "All Forms", schoolId: "sch_001", schoolName: "Port of Spain North Secondary", coversForms: ["Form 1", "Form 2", "Form 3", "Form 4", "Form 5", "Lower 6", "Upper 6"], assignedClassIds: [], subjects: [] },
    { id: "usr_counselor_01", name: "Ms. Tricia Boodoo", email: "t.boodoo@posns.edu.tt", role: "Guidance Counselor", schoolId: "sch_001", schoolName: "Port of Spain North Secondary", assignedClassIds: [], coversForms: [], subjects: [] },
    { id: "usr_teacher_01", name: "Ms. Sarah Ali", email: "s.ali@posns.edu.tt", role: "Teacher", schoolId: "sch_001", schoolName: "Port of Spain North Secondary", assignedClassIds: ["cls_1A", "cls_dummy_01"], coversForms: [], subjects: ["Mathematics", "Additional Mathematics"] }
];

function getCustomUsers() {
    try {
        const raw = localStorage.getItem('sentinel_custom_users');
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function saveCustomUser(user) {
    const list = getCustomUsers();
    const existingIdx = list.findIndex(u => u.id === user.id || (u.email && user.email && u.email.toLowerCase() === user.email.toLowerCase()));
    if (existingIdx !== -1) {
        list[existingIdx] = { ...list[existingIdx], ...user };
    } else {
        list.unshift(user);
    }
    localStorage.setItem('sentinel_custom_users', JSON.stringify(list));
}

function findLocalUser(identifier) {
    if (!identifier) return null;
    const clean = identifier.toLowerCase().trim();
    const customUsers = getCustomUsers();
    const seedUsers = (typeof window !== 'undefined' && window.SENTINEL_SEED_DATA && Array.isArray(window.SENTINEL_SEED_DATA.users)) ? window.SENTINEL_SEED_DATA.users : [];
    const allUsers = [...LOCAL_DATABASE_USERS, ...customUsers, ...seedUsers];

    return allUsers.find(u =>
        (u.email && u.email.toLowerCase() === clean) ||
        (u.id && u.id.toLowerCase() === clean) ||
        (u.name && u.name.toLowerCase() === clean) ||
        (u.name && u.name.toLowerCase().includes(clean)) ||
        (u.role && u.role.toLowerCase() === clean) ||
        (u.role && u.role.toLowerCase().includes(clean)) ||
        (clean.includes('ramjattan') && u.id === 'usr_ministry_01') ||
        (clean.includes('fitzwilliam') && u.id === 'usr_principal_01') ||
        (clean.includes('hosein') && u.id === 'usr_principal_02') ||
        (clean.includes('paul') && u.id === 'usr_principal_03') ||
        (clean.includes('mohammed') && u.id === 'usr_dean_01') ||
        (clean.includes('alleyne') && u.id === 'usr_dean_02') ||
        (clean.includes('boodoo') && u.id === 'usr_counselor_01') ||
        (clean.includes('ali') && u.id === 'usr_teacher_01')
    );
}

// Direct Database Authentication API (rejects unknown accounts, wrong passwords, and SQL injection)
async function performLogin(identifier, password) {
    const cleanIdent = (identifier || '').trim();
    const SQL_INJECTION_REGEX = /(['";=]|--|\/\*|\*\/|\b(SELECT|INSERT|UPDATE|DELETE|DROP|UNION|ALTER|EXEC|TRUNCATE|OR\s+1\s*=\s*1)\b)/i;

    if (!cleanIdent || !password) {
        throw new Error('Please provide your Name/Email and Password.');
    }
    if (SQL_INJECTION_REGEX.test(cleanIdent)) {
        throw new Error('Invalid input: SQL syntax or special characters are not allowed in the email field.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    try {
        const response = await fetch(`${API_BASE}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: cleanIdent, password }),
            signal: controller.signal
        });
        clearTimeout(timeout);
        const data = await response.json();
        if (!response.ok) {
            const authErr = new Error(data.error || 'Login failed');
            authErr.isAuthRejection = true;
            throw authErr;
        }
        localStorage.setItem('sentinel_user', JSON.stringify(data.user));
        return { success: true, user: data.user };
    } catch (err) {
        clearTimeout(timeout);
        if (err && err.isAuthRejection) {
            throw err;
        }
        // Offline-only fallback for known preset accounts with demo password
        const localMatch = findLocalUser(cleanIdent);
        if (localMatch && password === 'demo1234') {
            localStorage.setItem('sentinel_user', JSON.stringify(localMatch));
            return { success: true, user: localMatch };
        }
        throw new Error(err.message || 'Unable to reach authentication server.');
    }
}

async function performSignup(name, email, password, role) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
        const response = await fetch(`${API_BASE}/api/auth/signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, password, role }),
            signal: controller.signal
        });
        clearTimeout(timeout);
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || 'Signup failed');
        }
        localStorage.setItem('sentinel_user', JSON.stringify(data.user));
        return { success: true, user: data.user };
    } catch (err) {
        clearTimeout(timeout);
        if (err.name === 'AbortError') {
            throw new Error('Connection timed out. Make sure the server is running on port 5000.');
        }
        console.warn('API signup failed:', err.message);
        throw err;
    }
}

/**
 * Redirect the logged-in user to their role-appropriate dashboard.
 * Call this immediately after a successful login or signup.
 */
function redirectByRole(user) {
    if (!user || !user.role) {
        window.location.href = 'dashboard.html';
        return;
    }
    const role = user.role.toLowerCase();
    if (role.includes('teacher')) {
        window.location.href = 'teacher-dashboard.html';
    } else if (role.includes('dean')) {
        window.location.href = 'dean-dashboard.html';
    } else if (role.includes('counselor') || role.includes('counsellor') || role.includes('guidance')) {
        window.location.href = 'counselor-dashboard.html';
    } else if (role.includes('principal')) {
        window.location.href = 'principal-dashboard.html';
    } else if (role.includes('ministry') || role.includes('officer')) {
        window.location.href = 'dashboard.html';
    } else {
        window.location.href = 'dashboard.html';
    }
}
