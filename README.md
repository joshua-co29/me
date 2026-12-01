# Sentinel Edu

**Sentinel Edu** is a behavioral, attendance, Positive Behavioral Interventions and Supports (PBIS), and Student Support Services Division (SSSD) triage platform built for Trinidad and Tobago schools and the Ministry of Education.

---

## Prerequisites

- **Node.js** `v18+` (includes the built-in `node --test` runner used by the test suite)
- **npm** (bundled with Node.js)

---

## First-Time Setup & Starting the Server

1. **Install dependencies** from the project folder:
   ```bash
   npm install
   ```

2. **Start the server**:
   ```bash
   npm start
   ```
   *(Or run `node server.js` directly.)*

3. **Open the app in your browser**:
   - **Landing Page:** `http://localhost:5000`
   - **Staff Login Portal:** `http://localhost:5000/login.html`

> **Using a custom port (optional):**
> - **Windows PowerShell:** `$env:PORT=5050; npm start`
> - **macOS / Linux:** `PORT=5050 npm start`

> **How data & database sync work:**
> No local database installation is required. When the server boots, it connects to Supabase (`@supabase/supabase-js`) and mirrors data into `data/database.json` with offline fallback data in `data/seed.js`, so everything works out of the box even offline. Real-time updates sync across open browser tabs via SSE (`/api/events`), Supabase Realtime, and `BroadcastChannel`.

---

## Demo Login Credentials

All pre-seeded demo accounts share the password **`demo1234`**.

Enter any email (or full name) and password below on `http://localhost:5000/login.html`:

### Primary Role Accounts (One Per Role)

| Role | Staff Name | Email | Password | Landing Dashboard |
| :--- | :--- | :--- | :--- | :--- |
| **Ministry Education Officer** | Dr. Shirley Ramjattan | `s.ramjattan@moe.gov.tt` | `demo1234` | `dashboard.html` |
| **Principal** | Mr. Glen Fitzwilliam | `g.fitzwilliam@posns.edu.tt` | `demo1234` | `principal-dashboard.html` |
| **Dean of Discipline** | Mr. Roland Mohammed | `r.mohammed@posns.edu.tt` | `demo1234` | `dean-dashboard.html` |
| **Guidance Counselor** | Ms. Tricia Boodoo | `t.boodoo@posns.edu.tt` | `demo1234` | `counselor-dashboard.html` |
| **Teacher** | Ms. Sarah Ali | `s.ali@posns.edu.tt` | `demo1234` | `teacher-dashboard.html` |

### Additional Seeded School Accounts (Password: `demo1234`)

| Role | Staff Name | Email | School |
| :--- | :--- | :--- | :--- |
| **Principal** | Mrs. Carol Hosein | `c.hosein@sfet.edu.tt` | San Fernando East Technical (`sch_002`) |
| **Principal** | Ms. Anita Paul | `a.paul@aapc.edu.tt` | Arima Anglican Primary (`sch_003`) |
| **Dean of Discipline** | Mrs. Sandra Alleyne | `s.alleyne@posns.edu.tt` | Port of Spain North Secondary (`sch_001`) |
| **Teacher** | Mr. Kevin Ramsaran | `k.ramsaran@posns.edu.tt` | Port of Spain North Secondary (`sch_001`) |
| **Teacher** | Mrs. Diana Noel | `d.noel@posns.edu.tt` | Port of Spain North Secondary (`sch_001`) |
| **Teacher** | Mr. Joel Hercules | `j.hercules@posns.edu.tt` | Port of Spain North Secondary (`sch_001`) |
| **Teacher** | Ms. Paula Ramkhelawan | `p.ramkhelawan@posns.edu.tt` | Port of Spain North Secondary (`sch_001`) |
| **Teacher** | Mr. Carlos Reyes | `c.reyes@sfet.edu.tt` | San Fernando East Technical (`sch_002`) |
| **Teacher** | Ms. Yvonne Francis | `y.francis@sfet.edu.tt` | San Fernando East Technical (`sch_002`) |
| **Teacher** | Ms. June Rampersad | `j.rampersad@aapc.edu.tt` | Arima Anglican Primary (`sch_003`) |
| **Teacher** | Mr. Leon Beepath | `l.beepath@aapc.edu.tt` | Arima Anglican Primary (`sch_003`) |

---

## Role Capabilities Overview

- **Ministry Education Officer** (`dashboard.html`): National cross-school analytics, cohort cluster spike alerts (`/api/alerts/clusters`), intervention/disciplinary effectiveness scoring (`/api/analytics/resolution-effectiveness`), full student/school/teacher directories, incident logs, PBIS leaderboard, and Decision Engine (`engine.html`).
- **Principal** (`principal-dashboard.html`): School-scoped oversight across faculty (`teachers.html`), students (`students.html`), incidents (`incidents.html`), school cohort cluster alerts, resolution effectiveness analytics, and Decision Engine access.
- **Dean of Discipline** (`dean-dashboard.html`): Full Level 1–5 incident logging/updating, form-level filtering, attendance tracking, student conduct reviews, Statement of Conduct / SSSD dossier PDFs, and Decision Engine access.
- **Guidance Counselor** (`counselor-dashboard.html`): Student welfare triage, SSSD/guidance intervention logging & follow-up outcomes, Statement of Conduct / SSSD referral PDFs, and Decision Engine access.
- **Teacher** (`teacher-dashboard.html`): Homeroom & class rosters (`classes.html`), daily attendance marking, Level 1–2 infraction logging (Level 3–5 restricted to Deans/Principals via RBAC), and audited PBIS participation points (`participation-points.html`).

---

## Project Structure

```text
.
├── server.js                  # Express entry point, DB sync, SSE/Realtime push, /api/health, /api/engine/*
├── auth.js                    # Login, signup, RBAC routing, top navigation & dropdown controller
├── sw.js / manifest.json      # Offline-first PWA Service Worker and manifest
├── package.json               # Dependencies and npm scripts (start, test)
├── routes/                    # Modular Express route handlers
│   ├── auth.js                #   /api/auth/login, /api/auth/signup
│   ├── incidents.js           #   /api/incidents* CRUD & RBAC guards
│   ├── students.js            #   /api/students* & /api/attendance*
│   ├── academics.js           #   /api/schools*, /api/classes*, /api/staff*, /api/teachers*, /api/interventions*
│   └── analytics.js           #   /api/stats*, /api/sync/pull, /api/alerts/clusters, /api/analytics/*
├── js/                        # Modular frontend scripts
│   ├── live-sync.js           #   Offline queue, SSE/WebSocket sync & shared record helpers
│   ├── pdf-dossier.js         #   Statement of Conduct & SSSD Referral modal + PDF 1.4 writer
│   └── <page>.js              #   Page-specific controllers extracted from each HTML view
├── style/                     # Organized external stylesheets (style.css, common.css, dashboard.css, ...)
├── config/
│   └── matrixWeights.js       # Severity Matrix weights, recency decay & triage rules
├── data/
│   ├── database.json          # Local persistent JSON store
│   └── seed.js                # Offline fallback dataset
├── tests/                     # Automated unit, API integration, and security/RBAC tests
└── *.html                     # App views (index, login, dashboards, directories, engine)
```

---

## Running Automated Tests

Run all **22** unit, API integration, and security/RBAC tests:

```bash
npm test
```

*(Executes `node --test tests/unit.test.js tests/api.test.js tests/security.test.js`.)*
