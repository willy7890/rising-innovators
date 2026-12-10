# Deployment Guide

## Local Development (macOS, no Docker)

### Prerequisites
- Python 3.11+
- Node.js 18+
- Postgres.app (or local PostgreSQL)

### Database
```bash
/Applications/Postgres.app/Contents/Versions/latest/bin/psql -c "CREATE DATABASE rising_innovators;"
```

### Backend
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# create .env from ../.env.example
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

## Production (recommended)
- **Frontend:** build with `npm run build` and deploy to Vercel or Node server.
- **Backend:** run with Gunicorn/Uvicorn workers behind Nginx/Caddy (HTTPS).
- **Database:** managed PostgreSQL.
- **Storage:** S3-compatible bucket for uploads.
- **Secrets:** environment variables / secret manager.
- **Migrations:** run `alembic upgrade head` during deploy.

## Required Environment Variables
See `.env.example`. Key ones:
- `DATABASE_URL`, `SECRET_KEY`, `FRONTEND_URL`, `BACKEND_URL`, `CORS_ORIGINS`
- SMTP settings for real email delivery
- GitHub OAuth credentials for GitHub integration

## Permanent Cloud Storage (Render)
Render's local filesystem is ephemeral — uploads written to `./uploads` or
`./private_uploads` are lost on redeploy/instance replacement. Production
must use S3-compatible object storage:

- `STORAGE_BACKEND=s3`
- `S3_BUCKET` (private bucket), `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
- `S3_ENDPOINT_URL` — only for S3-compatible stores (e.g. Cloudflare R2: `https://<account-id>.r2.cloudflarestorage.com`); empty for AWS S3
- `S3_PREFIX` — optional key prefix

File bytes are stored only in the bucket; PostgreSQL keeps `s3/<key>`
references. Submission/chat files are streamed by the backend after
authorization checks (no public/signed URLs, no credentials in frontend code).
Verify a deploy via `GET /health` → `"storage_backend": "s3"`. After first
deploy, migrate any pre-existing local uploads with
`python scripts/migrate_uploads_to_s3.py` (supports `--dry-run`).

## Production Hardening Checklist
- Use strong `SECRET_KEY` and rotate credentials
- Enable HTTPS (required for browser geolocation)
- Configure a private S3-compatible bucket (`STORAGE_BACKEND=s3`); private files are served through authorization-checked backend endpoints, never public URLs
- Add rate limiting (auth, uploads)
- Add centralized logging/monitoring
- Run DB backups and migrations
- Restrict CORS to trusted origins
