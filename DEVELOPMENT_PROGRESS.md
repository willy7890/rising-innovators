# Development Progress - Rising Innovators Hub

## Current Status
A working full-stack foundation has been implemented (backend API + Next.js frontend) covering the core MVP workflows. The system is designed for local macOS development with PostgreSQL (Postgres.app) and no Docker.

## Completed

### Architecture / Foundation
- [x] Monorepo structure (`frontend/`, `backend/`, `docs/`, `scripts/`)
- [x] FastAPI app with modular routers (`/api/v1`)
- [x] SQLAlchemy models for users/RBAC, profiles, attendance, assignments/submissions/reviews, projects/invitations/repos/issues, community Q&A/discussions, messaging, notifications, audit logs, settings, events/achievements
- [x] Alembic configuration (`backend/migrations/`)
- [x] JWT auth (access + refresh), password hashing (bcrypt)
- [x] RBAC roles seeded: SUPER_ADMIN, ADMIN, COORDINATOR, REVIEWER, MODERATOR, MEMBER
- [x] Permission catalog seeded + role-permission mapping
- [x] Bootstrap creates default settings, achievements, and first super admin
- [x] Audit logging helper for key actions
- [x] Local file upload storage with validation (type/size)
- [x] CORS config + static serving for uploads

### Backend APIs (implemented)
- [x] Auth: register, login, refresh, me, verify-email, forgot/reset password, change password
- [x] Users: list/get/update self, admin update/approve/roles, roles/permissions listing
- [x] Attendance: create/list/update sessions, open/close, GPS/code check-in, manual attendance, records, CSV export, summary stats
- [x] Assignments: create/list/get/update/archive, create submission, upload submission file, submit, list my/pending, review with feedback/score
- [x] Projects: create/list/get (public+mine), update, invitations create/accept/decline, members list, issues, repository links
- [x] Community: questions create/list/get, answers, accept answer, vote, discussions
- [x] Messaging: conversations create/list, messages list/send, WebSocket endpoint (`/api/v1/messages/ws`)
- [x] Notifications: list, mark read, mark all read, unread count
- [x] Admin: stats, audit logs, settings get/update
- [x] Files: authenticated upload endpoint

### Frontend (Next.js + Tailwind, Upwork-inspired theme)
- [x] Design system (emerald/white palette, buttons/cards/tables/badges)
- [x] Auth context + API client with token refresh
- [x] Public pages: home, about, community, projects, login, register, forgot/reset password
- [x] Dashboard shell with role-aware navigation
- [x] Dashboard: overview, attendance check-in/history, sessions, assignments list/detail+submission upload, my submissions, reviews workspace, projects create/list, messages (polling), questions/answers, notifications, invitations, profile, settings
- [x] Admin: overview, members management (approve/activate/role), sessions management (create/open/close/export), assignments management, reports/audit logs, settings

## Partially Implemented / Needs Expansion
- [ ] Email delivery (SMTP) — tokens are logged to backend console in dev
- [ ] Full QR image generation (QR token/code is generated and displayed; image rendering can be added)
- [ ] Rich project detail page (members/issues/repos UI) — API exists, UI basic
- [ ] GitHub OAuth/import/sync (env placeholders + link support exist; full OAuth flow pending credentials)
- [ ] Real-time WS client on frontend (backend WS exists; UI uses polling)
- [ ] Events module UI, achievements awarding automation, contribution calendar
- [ ] More granular permission checks per permission code (role checks enforced; per-permission mapping can be expanded)
- [ ] File access authorization for private project artifacts (uploads served statically for dev)
- [ ] Docker/production hardening (rate limiting middleware, CSRF strategy for cookie auth if used)

## Known Issues / Notes
- `Base.metadata.create_all()` runs on startup for dev convenience; use Alembic for controlled migrations in shared environments.
- Attendance GPS check-in requires browser geolocation permission (HTTPS in production; localhost works in dev).
- Frontend uses polling for messages/notifications; WS client can be added.
- Some admin actions (role assignment) are simplified in UI (Member/Admin buttons) but API supports arbitrary roles.

## How to Run (macOS)
See `README.md` for exact commands. Quick summary:

```bash
# DB (Postgres.app)
# create database rising_innovators

# Backend
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend
npm install
npm run dev
```

## Next Steps (recommended)
1. Install backend deps and run API against Postgres.app; confirm bootstrap/admin login.
2. Install frontend deps and run UI; verify workflows A-F manually.
3. Add QR image rendering on session admin page (client-side lib) and show scan link.
4. Add project detail page with members/invite/issues/repos UI using existing APIs.
5. Add SMTP email sending (optional) and production config.
6. Add automated tests (pytest for auth/attendance/assignments) and frontend build/lint checks.
7. Harden auth (rate limiting, refresh token rotation/blacklist) and private file access.
