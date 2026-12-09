# API Documentation

Base URL: `http://localhost:8000/api/v1`
OpenAPI: `http://localhost:8000/api/docs`

## Auth
- `POST /auth/register` - register member
- `POST /auth/login` - login (returns access + refresh tokens)
- `POST /auth/refresh` - refresh tokens
- `GET /auth/me` - current user
- `POST /auth/verify-email` - verify email token
- `POST /auth/forgot-password` - request reset token (logged in dev)
- `POST /auth/reset-password` - reset password
- `POST /auth/change-password` - change password (auth)

## Users / RBAC
- `GET /users/me` - my profile
- `PATCH /users/me` - update profile
- `GET /users` - list users (admin sees all; members see approved/active)
- `GET /users/{id}` - get user
- `PATCH /users/{id}` - admin update (approve/roles/active)
- `GET /users/roles/all` - list roles
- `POST /users/roles` - create role (super admin)
- `GET /users/permissions/all` - list permissions

## Attendance
- `POST /attendance/sessions` - create session (admin/coordinator)
- `GET /attendance/sessions` - list sessions
- `GET /attendance/sessions/{id}` - get session
- `PATCH /attendance/sessions/{id}` - update session
- `POST /attendance/sessions/{id}/open` - open attendance
- `POST /attendance/sessions/{id}/close` - close attendance
- `POST /attendance/sessions/{id}/check-in` - check in (GPS/QR/code)
- `GET /attendance/sessions/{id}/records` - session records (admin/coordinator)
- `POST /attendance/sessions/{id}/manual` - manual attendance update
- `GET /attendance/sessions/{id}/export` - CSV export
- `GET /attendance/my` - my attendance
- `GET /attendance/stats/summary` - summary stats

## Assignments / Submissions / Reviews
- `POST /assignments` - create assignment
- `GET /assignments` - list assignments
- `GET /assignments/{id}` - get assignment
- `PATCH /assignments/{id}` - update assignment
- `DELETE /assignments/{id}` - archive assignment
- `POST /assignments/{id}/submissions` - create submission (draft/submitted)
- `GET /assignments/{id}/submissions` - list submissions for assignment (staff)
- `GET /assignments/submissions/my` - my submissions
- `GET /assignments/submissions/pending` - pending review queue
- `GET /assignments/submissions/{id}` - submission detail (owner/staff)
- `POST /assignments/submissions/{id}/files` - upload file (multipart `file`)
- `POST /assignments/submissions/{id}/submit` - mark submitted
- `POST /assignments/submissions/{id}/review` - review submission

## Projects
- `POST /projects` - create project
- `GET /projects` - list visible projects (`?mine=true` supported)
- `GET /projects/public` - public projects
- `GET /projects/{id}` - get project
- `GET /projects/slug/{slug}` - public project by slug
- `PATCH /projects/{id}` - update project
- `POST /projects/{id}/invitations` - invite member
- `GET /projects/invitations/my` - my invitations
- `POST /projects/invitations/{id}/accept` - accept
- `POST /projects/invitations/{id}/decline` - decline
- `GET /projects/{id}/members` - list members
- `GET /projects/{id}/issues` / `POST /projects/{id}/issues` - issues
- `GET /projects/{id}/repositories` / `POST /projects/{id}/repositories` - repo links

## Community
- `POST /community/questions` / `GET /community/questions` / `GET /community/questions/{id}`
- `POST /community/questions/{id}/answers` / `GET /community/questions/{id}/answers`
- `POST /community/questions/{id}/accept/{answer_id}`
- `POST /community/questions/{id}/vote?value=1|-1`
- `POST /community/discussions` / `GET /community/discussions`

## Messaging
- `POST /messages/conversations` - create conversation
- `GET /messages/conversations` - my conversations
- `GET /messages/conversations/{id}/messages` - list messages
- `POST /messages/conversations/{id}/messages` - send message
- `WS /messages/ws?token=<access_token>` - realtime socket

## Notifications
- `GET /notifications` - list
- `POST /notifications/{id}/read` - mark read
- `POST /notifications/read-all` - mark all read
- `GET /notifications/unread-count` - unread count

## Admin
- `GET /admin/stats` - dashboard stats
- `GET /admin/audit-logs` - audit logs
- `GET /admin/settings` - settings
- `PUT /admin/settings/{key}?value=...` - update setting

## Files
- `POST /files/upload` - upload file (multipart)
- Uploaded files served from `/uploads/...` in dev
