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

## Production Hardening Checklist
- Use strong `SECRET_KEY` and rotate credentials
- Enable HTTPS (required for browser geolocation)
- Configure S3 and signed URLs for private files
- Add rate limiting (auth, uploads)
- Add centralized logging/monitoring
- Run DB backups and migrations
- Restrict CORS to trusted origins
