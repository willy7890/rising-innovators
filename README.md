# Rising Innovators Hub

Rising Innovators Hub is a full-stack community platform for innovators and developers. It combines member management, attendance verification, learning/assignments, submission reviews, project collaboration, community Q&A, notifications, and real-time messaging.

## Stack

- **Frontend:** Next.js 14 (App Router), TypeScript, Tailwind CSS, Lucide icons
- **Backend:** FastAPI, SQLAlchemy, Alembic, Pydantic, JWT auth
- **Database:** PostgreSQL (Postgres.app supported on macOS)
- **Realtime:** WebSockets (FastAPI)
- **Storage:** Permanent S3-compatible cloud object storage in production (`STORAGE_BACKEND=s3`; AWS S3 or Cloudflare R2 via `S3_ENDPOINT_URL`). Local disk (`STORAGE_BACKEND=local`) is development-only — Render's filesystem is ephemeral, so production uploads must never go there.

## Repository Structure

```text
rising-innovators/
  frontend/                 # Next.js app
    src/app/                # Pages (public, dashboard, admin)
    src/components/         # Layout/UI components
    src/context/            # Auth context
    src/lib/                # API client, types
  backend/
    app/
      api/v1/endpoints/     # REST endpoints
      core/                 # config, db, security, deps, bootstrap
      models/               # SQLAlchemy models
      schemas/              # Pydantic schemas
      services/             # notifications, storage helpers
      websocket/            # (WS handled in messages endpoint)
    migrations/             # Alembic
    tests/
  docs/
  .env.example
  README.md
```

## Prerequisites (macOS)

- Python 3.11+
- Node.js 18+
- PostgreSQL (recommended: [Postgres.app](https://postgresapp.com/))

## 1) Database Setup (Postgres.app)

1. Install and open Postgres.app.
2. Create a database:

```bash
/Applications/Postgres.app/Contents/Versions/latest/bin/psql -c "CREATE DATABASE rising_innovators;"
```

> If your Postgres user differs, update `DATABASE_URL` in `.env`.

## 2) Backend Setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example ../.env   # or create backend/.env; app reads .env from working dir
```

Create a `.env` in the project root (or `backend/`) based on `.env.example` and set:

```env
DATABASE_URL=postgresql+psycopg2://YOUR_MAC_USER@localhost:5432/rising_innovators
SECRET_KEY=replace-with-a-long-random-secret
```

Run the API:

```bash
cd backend
source .venv/bin/activate
uvicorn app.main:app --reload --port 8000
```

- API: http://localhost:8000
- Docs (OpenAPI): http://localhost:8000/api/docs
- Health: http://localhost:8000/health

On startup the app creates tables (dev convenience) and bootstraps default roles/permissions/settings and the first super admin.

### Default Admin (change in production)

- Email: `admin@risinginnovators.local`
- Password: `ChangeMe123!`

## 3) Frontend Setup

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Frontend: http://localhost:3000

### One-command dev (Postgres + backend + frontend)

```bash
./scripts/dev.sh   # from the project root; starts whatever is not already running
```

> **Troubleshooting `net::ERR_CONNECTION_REFUSED` on `localhost:8000`** (e.g. on
> `/api/v1/auth/register`): nothing is listening on port 8000 — the backend is
> not running (starting only the frontend is not enough), or PostgreSQL is down
> so the backend crashed on startup. Run `./scripts/dev.sh` above, or check
> `curl http://localhost:8000/health` in a terminal.

## Core Workflows

### A. Register/Login
- Register at `/register` (approval may be required by setting `require_admin_approval`).
- Admin approves members in `/admin/members`.
- Login at `/login`.

### B. Attendance
- Admin creates a session in `/admin/sessions` (location, radius, code, QR token).
- Admin opens session.
- Member checks in at `/dashboard/attendance` via GPS or attendance code.
- Backend validates time window, radius, duplicates.
- Admin exports CSV report.

### C. Assignments & Reviews
- Admin creates assignment in `/admin/assignments`.
- Member opens assignment, uploads file, submits.
- Reviewer/Admin reviews in `/dashboard/reviews` with score/feedback/status.
- Member sees status and can resubmit.

### D. Projects & Collaboration
- Member creates project in `/dashboard/projects`.
- Invites member (API: `POST /api/v1/projects/{id}/invitations`).
- Invitee accepts in `/dashboard/invitations`.

### E. Q&A
- Member posts question in `/dashboard/questions`.
- Others answer; author accepts answer.

### F. Messaging
- Member starts direct conversation in `/dashboard/messages`.
- Messages stored in PostgreSQL; WebSockets (`/api/v1/messages/ws`, `/api/v1/notifications/ws`, both token-authenticated with automatic frontend reconnection + polling fallback) push new messages, `NEW MESSAGE` popups (sender name/avatar, preview, unread count, time, Open Conversation), and per-conversation/total unread counts.
- Unread state is explicit: `GET /api/v1/messages/unread-summary` reports counts; `POST /api/v1/messages/conversations/{id}/read` clears one conversation (called by the UI only while that conversation is open and visible — fetching/polling never marks messages read).

### G. Permanent image/file storage
- Production (`STORAGE_BACKEND=s3`): every upload (assignment submissions, chat media, avatars, group pictures) is written to a **private** S3-compatible bucket; PostgreSQL stores the permanent reference (`s3/<key>`, `storage_backend`, `storage_key`) on `submission_files` / `attachments`, and `users.avatar_url` / `conversations.group_avatar_url` hold the avatar references.
- Bytes are only served through authorization-checked endpoints (submission content: owner/staff; chat attachments: uploader/conversation members) streaming from the bucket, so images survive browser close, logout, backend restarts and redeploys. Avatars/group pictures stream via `GET /api/v1/users/{id}/avatar` and `GET /api/v1/files/content/{key}`.
- Migrate pre-existing local uploads once after configuring the bucket: `cd backend && python ../scripts/migrate_uploads_to_s3.py --dry-run` then without `--dry-run`.
- Required Render env vars: `STORAGE_BACKEND=s3`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_ENDPOINT_URL` (Cloudflare R2/MinIO only; leave empty for AWS S3). `GET /health` reports `storage_backend` so a deploy can be verified. Never expose these credentials to the frontend.

## Migrations (Alembic)

```bash
cd backend
source .venv/bin/activate
alembic revision --autogenerate -m "init"
alembic upgrade head
```

> For development, the app also runs `Base.metadata.create_all()` on startup.

## Tests

```bash
cd backend
source .venv/bin/activate
pytest -q
```

## Security Notes

- Passwords hashed with bcrypt.
- JWT access + refresh tokens.
- RBAC enforced on backend via role dependencies.
- Attendance location used only at check-in; no continuous tracking.
- File uploads validated by extension and size (10MB limit).
- Audit logs recorded for key actions.
- Do not commit real secrets. Use `.env`.

## Documentation

See `/docs` and:
- `DEVELOPMENT_PROGRESS.md`
- `docs/SYSTEM_ARCHITECTURE.md`
- `docs/DATABASE_SCHEMA.md`
- `docs/API_DOCUMENTATION.md`
- `docs/AUTHENTICATION_AND_PERMISSIONS.md`
- `docs/ATTENDANCE_SYSTEM.md`
- `docs/ASSIGNMENT_WORKFLOW.md`
- `docs/PROJECT_COLLABORATION.md`
- `docs/DEPLOYMENT_GUIDE.md`
- `docs/TESTING_REPORT.md`
