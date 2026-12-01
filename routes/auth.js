// ─────────────────────────────────────────────────────────────────────────────
// Sentinel Edu — Authentication Routes (routes/auth.js)
// Handles staff login (with SQLi guard & bcrypt verification) and signup.
// ─────────────────────────────────────────────────────────────────────────────
const bcrypt = require('bcryptjs');

/** Registers /api/auth/* endpoints onto the Express app. */
function registerAuthRoutes(app, ctx) {
    const { db, supabase, saveDb } = ctx;

    // ── Login ────────────────────────────────────────────────────────────────
    app.post('/api/auth/login', async (req, res) => {
        try {
            const { identifier, password } = req.body;

            if (!identifier || !password) {
                return res.status(400).json({ error: 'Please provide your Name/Email and Password.' });
            }

            const SQL_INJECTION_REGEX = /(['";=]|--|\/\*|\*\/|\b(SELECT|INSERT|UPDATE|DELETE|DROP|UNION|ALTER|EXEC|TRUNCATE|OR\s+1\s*=\s*1)\b)/i;
            if (SQL_INJECTION_REGEX.test(identifier)) {
                return res.status(400).json({
                    error: 'Invalid input: SQL syntax or special characters are not allowed in the email field.'
                });
            }

            const cleanIdent = identifier.toLowerCase().trim();

            // Match by email (exact), name (exact / includes), or role
            const user = db.users.find(u =>
                u.email.toLowerCase() === cleanIdent ||
                u.name.toLowerCase()  === cleanIdent ||
                u.name.toLowerCase().includes(cleanIdent) ||
                u.role.toLowerCase()  === cleanIdent ||
                u.role.toLowerCase().includes(cleanIdent)
            );

            if (!user) {
                return res.status(401).json({ error: 'There is no account with this email.' });
            }

            const passwordValid = await bcrypt.compare(password, user.passwordHash);
            if (!passwordValid) {
                return res.status(401).json({ error: 'Invalid password. Please check and try again.' });
            }

            // Resolve school name if schoolId is present
            let schoolName = null;
            if (user.schoolId) {
                const school = db.schools.find(s => s.id === user.schoolId);
                if (school) schoolName = school.name;
            }

            console.log(`[Login] ${user.name} (${user.role}) ✓`);

            res.json({
                success: true,
                user: {
                    id:               user.id,
                    name:             user.name,
                    email:            user.email,
                    role:             user.role,
                    schoolId:         user.schoolId        || null,
                    schoolName:       schoolName,
                    assignedClassIds: user.assignedClassIds || [],
                    coversForms:      user.coversForms      || [],
                    deanCoverage:     user.deanCoverage     || null,
                    subjects:         user.subjects         || []
                }
            });
        } catch (err) {
            console.error('Login error:', err);
            res.status(500).json({ error: 'Login error: ' + err.message });
        }
    });

    // ── Sign Up ──────────────────────────────────────────────────────────────
    app.post('/api/auth/signup', async (req, res) => {
        try {
            const { name, email, password, role, schoolId } = req.body;

            if (!name || !email || !password) {
                return res.status(400).json({ error: 'Full name, email, and password are required.' });
            }

            const cleanEmail = email.toLowerCase().trim();

            const exists = db.users.find(u => u.email.toLowerCase() === cleanEmail);
            if (exists) {
                return res.status(409).json({ error: 'An account with this email already exists.' });
            }

            const passwordHash = await bcrypt.hash(password, 10);

            const newUser = {
                id:               'usr_' + Date.now(),
                name:             name.trim(),
                email:            cleanEmail,
                role:             role || 'Staff Member',
                schoolId:         schoolId || null,
                assignedClassIds: [],
                coversForms:      [],
                deanCoverage:     null,
                subjects:         [],
                passwordHash,
                createdAt:        new Date().toISOString()
            };

            db.users.push(newUser);
            saveDb();

            // Optional Supabase sync
            if (supabase) {
                supabase.from('users').upsert({
                    id: newUser.id,
                    name: newUser.name,
                    email: newUser.email,
                    role: newUser.role,
                    school_id: newUser.schoolId || null,
                    password_hash: passwordHash,
                    created_at: newUser.createdAt
                }).then(({ error }) => {
                    if (error) console.warn('[Supabase Sync] Users sync notice:', error.message);
                }).catch(err =>
                    console.warn('[Supabase Sync] Users sync error:', err.message)
                );
            }

            console.log(`[Signup] ${newUser.name} (${newUser.email}) - ${newUser.role}`);

            // Resolve school name for response
            let schoolName = null;
            if (newUser.schoolId) {
                const school = db.schools.find(s => s.id === newUser.schoolId);
                if (school) schoolName = school.name;
            }

            res.status(201).json({
                success: true,
                user: {
                    id:         newUser.id,
                    name:       newUser.name,
                    email:      newUser.email,
                    role:       newUser.role,
                    schoolId:   newUser.schoolId,
                    schoolName: schoolName
                }
            });
        } catch (err) {
            console.error('Signup error:', err);
            res.status(500).json({ error: 'Signup failed: ' + err.message });
        }
    });
}

module.exports = { registerAuthRoutes };
