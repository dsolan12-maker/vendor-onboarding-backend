# Vendor Onboarding System — Backend

A real REST API and database for the India Today Group Vendor Onboarding System,
replacing the in-memory mock data in the front-end prototype (`vendor-onboarding-system.html`).

Runs out of the box with **no external accounts** — Deepvue, SAP, and email all
fall back to mock implementations until you add real credentials to `.env`.

## Requirements

- Node.js **22.5 or newer** (uses the built-in `node:sqlite` module — no native
  compiler, no Postgres, nothing else to install for local development)

## Quick start

```bash
cd backend
npm install
cp .env.example .env        # then optionally fill in real keys later
npm run seed                # creates data.sqlite and loads demo data
npm start                   # http://localhost:4000
```

In a second terminal, run the smoke test to exercise the main flows end to end
(login, escalation claim/approve, admin-assisted entry, registration,
risk-tiered modification, leadership actions, group-company extension):

```bash
node smoke-test.js
```

It starts its own copy of the server on port 4001, so it's safe to run while
`npm start` is also running on port 4000.

Demo accounts after seeding (all share the password `demo1234`):

| Role | Email |
|---|---|
| Admin (Super Admin) | priya.nair@aajtak.com |
| Admin | rohit.sharma@aajtak.com |
| Admin | anjali.verma@aajtak.com |
| Approver | s.iyer@aajtak.com |
| Approver | karan.mehta@aajtak.com |
| Vendor | vikram@sharmaprint.com |

Check it's running:

```bash
curl http://localhost:4000/api/health
```

## Project layout

```
src/
  server.js               Express app + route mounting
  db/
    schema.sql            Table definitions (plain SQL, portable to Postgres)
    db.js                 Connection + run/get/all helpers (node:sqlite)
    seed.js                Demo data matching the front-end prototype
  middleware/
    auth.js                JWT verification + role guard
  routes/
    auth.routes.js         Login (all 3 roles), vendor invite flow, forgot password
    vendors.routes.js       Registration, admin-assisted entry, modification, SAP creation, group-company extension
    escalations.routes.js   Claim / approve / reject for the Level 2 pool
    admins.routes.js        Directory + Level 1 leadership actions (promote/demote/assign-duty/add/remove)
    companyCodes.routes.js  The 5 company codes
    audit.routes.js         Filtered audit log
  services/
    deepvue.service.js     Real Deepvue integration + mock fallback
    sap.service.js          SAP write-back + mock fallback
    email.service.js        Broadcast/notification email + mock fallback
    audit.helper.js          Shared "write an audit entry, maybe broadcast" helper
  utils/
    auth.js                 ID generation, password hashing, JWT signing
```

## Mock mode vs. live mode

Each service checks its own environment variables and switches itself into
live mode automatically — nothing else in the codebase needs to change:

| Service | Mock mode (default) | Live mode (set in `.env`) |
|---|---|---|
| Deepvue | Deterministic pass/fail (type `FAIL` in a PAN/GST field to fail it) | `DEEPVUE_CLIENT_ID` + `DEEPVUE_CLIENT_SECRET` |
| SAP | Random code with the correct prefix (1/2/3/5 per §10.7) | `SAP_BASE_URL` + `SAP_API_KEY` |
| Email | Logs to the console | `SMTP_HOST` + `SMTP_USER` + `SMTP_PASS` |

`GET /api/health` tells you which mode each is currently in.

## Deploying for free (testing purposes)

This stack is genuinely deployable on free tiers — here's the exact path, using Render for hosting and Mailtrap for email. (Database stays as the SQLite file already described above — it resets on every Render restart/redeploy, and the server re-seeds itself automatically when that happens, so there's nothing manual to do.)

**1. Push this `backend/` folder to a GitHub repo** (Render deploys from Git).

**2. Create the backend on Render:**
- [render.com](https://render.com) → New → Web Service → connect your repo
- Root directory: `backend` (if the repo has other folders alongside it)
- Build command: `npm install`
- Start command: `npm start`
- Instance type: Free
- No persistent disk needed — leave that off

**3. Set environment variables on Render** (Settings → Environment):
- `JWT_SECRET` — any long random string
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` — from your Mailtrap inbox's SMTP Settings tab (mailtrap.io, free, no card)
- Leave `DEEPVUE_*` and `SAP_*` blank to stay in mock mode

**4. Deploy.** Render gives you a URL like `https://your-service.onrender.com`. Hit `https://your-service.onrender.com/api/health` to confirm it's up — first request after idle takes ~30-50 seconds (free tier spin-up), after that it's normal speed.

**5. Point the front-end at it.** In `vendor-onboarding-system.html`, find this line near the top of the `<script>` block:
```js
const API_BASE = (new URLSearchParams(location.search).get('api')) || 'http://localhost:4000';
```
Either open the file with `?api=https://your-service.onrender.com` added to the URL every time, or just replace `'http://localhost:4000'` with your actual Render URL so it's the default.

**6. Host the front-end itself** (optional, but makes it a real shareable link instead of a local file): drag-and-drop `vendor-onboarding-system.html` onto [Netlify](https://app.netlify.com/drop) — free, no signup required for that drop-zone, gives you a public URL instantly. CORS is already enabled on the backend, so this works cross-domain with no extra config.

## Using real people instead of the sample team

Open `src/db/seed.js` — the first ~25 lines are a clearly marked block with three things to edit:

- `INITIAL_PASSWORD` — the password every seeded account starts with
- `REAL_ADMINS` — array of `{name, email}`. First one becomes Super Admin.
- `REAL_APPROVERS` — array of `{name, email}`, 2-3 people per spec
- `INCLUDE_SAMPLE_VENDORS` — set to `false` to drop the fictional example vendors (Sharma Print Solutions, Aakash Logistics, etc.) entirely and start clean

Edit those, then `npm run seed` locally to test, or just redeploy on Render — the auto-seed-on-empty-database check means the next boot picks up your changes automatically. Real names show up immediately in the front-end's login screen demo-account buttons too, since those just call the real login endpoint with whatever's actually in the database.

There's no self-service "Add approver" or "Remove approver" in the UI yet (admins can be added/removed through the Level 1 leadership screen; approvers currently can't be, by spec design — only Level 1 admin roles are described as self-service in the spec). To change who's an approver, edit this file and redeploy.

## What this testing setup can't do yet

Worth knowing before you hand this to real colleagues:

- **Data doesn't survive a Render free-tier restart.** Anything added during a session — new vendors, decisions, role changes — is wiped whenever the service spins down from inactivity or you redeploy. Each cold start comes back to whatever's in `seed.js`, not where you left off. This is the tradeoff for free, zero-config hosting; a paid persistent disk or a real database (Neon/Supabase) removes this limitation if you need it later.
- **No self-service password reset.** "Forgot password?" generates a reset token in the database but there's no page yet to actually use it and set a new password. If someone forgets theirs, you'll need to re-run the seed (which resets it to `INITIAL_PASSWORD`) or ask me to build the missing reset page.
- **Verification results are fake.** PAN/GST/MSME/CIN/ITR checks are deterministic mock data, not real government records — useful for testing the workflow, not for testing whether a real PAN is actually valid. (Same FAIL-trigger convention as before: type `FAIL` into a PAN/GST field to preview a failed check on demand.)
- **Nothing gets created in real SAP.** "Create in SAP" generates a realistic-looking code and stores it, but no real SAP system is touched.
- **Emails stay inside Mailtrap's sandbox.** Anyone you invite won't get a real email — you (or they) have to log into the shared Mailtrap inbox to see what would have been sent. Fine for testing the workflow, not for testing whether real people actually receive and act on real invitations.
- **File uploads are decorative.** Every "Upload" button shows a confirmation but nothing is actually stored anywhere.
- **No live updates between two people testing at once.** If an admin and an approver are both using the system simultaneously, neither sees the other's actions until they navigate to refresh that screen — there's no real-time push.
- **Free-tier cold starts.** First request after ~15 minutes of no traffic takes 30-50 seconds to wake the service back up. Testers should expect that delay once, not assume it's broken.

## Other known gaps before this is production-ready

- **Deepvue endpoint paths**: only PAN Basic and the ITR download endpoint
  are confirmed exact from Deepvue's public docs at the time this was
  written. GST/CIN/MSME/TDS-206 paths in `deepvue.service.js` are flagged
  with comments — confirm them against your own dashboard's API reference
  before flipping to live mode.
- **SAP integration**: there's no universal "SAP API" — `sap.service.js` is
  a clean interface with a mock implementation; the real call depends on
  what your SAP team exposes (OData service, RFC/BAPI, or a PI/PO facade).
- **Bank account re-verification**: account number/IFSC changes in the
  modification flow are flagged as needing a penny-drop or similar bank
  verification provider — Deepvue's Bank Account Verification API is a
  reasonable fit, currently mocked the same way as everything else.
- **node:sqlite is experimental** (Node's own label, not a comment on
  stability we've observed). Fine for development and modest production
  loads; swap `src/db/db.js` for a Postgres connection if you outgrow it —
  `schema.sql` was written to be portable.
