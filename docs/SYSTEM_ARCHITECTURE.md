# System Architecture - Rising Innovators Hub

## Overview
Rising Innovators Hub is a modular full-stack web application:

- **Frontend (Next.js / TypeScript):** UI, dashboards, forms, role-aware navigation.
- **Backend (FastAPI / Python):** REST API (`/api/v1`), auth/RBAC, business logic, WebSocket messaging.
- **Database (PostgreSQL):** persistent relational data.
- **File Storage:** local uploads in development (`backend/uploads`), S3-compatible configuration supported.
- **Realtime:** WebSocket endpoint for chat events.

## Architecture Style
- Modular monolith (backend) with domain-oriented modules.
- API-first design with OpenAPI docs (`/api/docs`).
- Frontend uses a typed API client and auth context.

## Backend Modules
- `auth`: registration, login, tokens, password reset, email verification
- `users`: profiles, member management, roles
- `attendance`: sessions, check-in validation (GPS/QR/code), reports
- `assignments`: assignments, submissions, file uploads, reviews
- `projects`: projects, members, invitations, repositories, issues
- `community`: questions, answers, votes, discussions
- `messages`: conversations/messages + WebSocket
- `notifications`: in-app notifications
- `admin`: stats, audit logs, settings

## Data Flow (Example: Attendance Check-in)
1. Member opens session in frontend.
2. Browser requests GPS location (user action only).
3. Frontend calls `POST /api/v1/attendance/sessions/{id}/check-in`.
4. Backend validates session open/time/duplicate/radius/code/QR.
5. Backend stores attendance record + audit log + notification.
6. Admin views records and exports CSV.

## Security
- JWT access/refresh tokens.
- Bcrypt password hashing.
- Role-based access control (backend dependencies).
- Input validation via Pydantic.
- Upload validation (extension/size).
- Audit logs for sensitive actions.

## Deployment (Target)
- Frontend: Vercel/Node host
- Backend: Uvicorn/Gunicorn behind reverse proxy
- DB: managed PostgreSQL
- Object storage: S3-compatible bucket
- HTTPS required for geolocation in production
