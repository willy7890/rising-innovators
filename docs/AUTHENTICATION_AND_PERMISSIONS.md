# Authentication & Permissions

## Authentication
- **Registration:** `POST /api/v1/auth/register` creates a user + profile and assigns `MEMBER` role.
- **Approval workflow:** controlled by `require_admin_approval` system setting (default `true`). New users may need admin approval before login.
- **Login:** `POST /api/v1/auth/login` returns JWT access + refresh tokens.
- **Refresh:** `POST /api/v1/auth/refresh` returns a new token pair.
- **Password storage:** PBKDF2-SHA256 hash (stdlib `hashlib`, salted). This keeps the project runnable on macOS without native crypto build issues; can be swapped to bcrypt/argon2 in production.
- **Tokens:** signed HMAC-SHA256 tokens (stdlib) with expiry and type claims (`access`, `refresh`, `verify_email`, `reset_password`).
- **Password reset:** token generated and logged to backend console in dev; endpoint `/auth/reset-password` accepts token.
- **Email verification:** token generated and logged to backend console in dev; endpoint `/auth/verify-email` validates it.

## Authorization (RBAC)
RBAC is enforced in backend dependencies (`app/core/deps.py`).

### Default Roles
- **SUPER_ADMIN:** full access
- **ADMIN:** manage members/sessions/assignments/projects/community/reports
- **COORDINATOR:** sessions/attendance/group coordination
- **REVIEWER:** review submissions
- **MODERATOR:** moderate community/messages
- **MEMBER:** standard member access

### Permission Catalog
`users:read`, `users:manage`, `roles:manage`, `sessions:manage`, `attendance:manage`, `assignments:manage`, `submissions:review`, `projects:manage`, `community:moderate`, `messages:moderate`, `settings:manage`, `reports:view`, `audit:view`.

### Enforcement
- Route-level role guards via `require_roles(...)`.
- Object-level checks in services/routes (e.g., project visibility/membership, submission owner vs staff, invitation owner).
- Frontend hides admin nav items by role, but backend remains the source of truth.

## Recommended Production Hardening
- Move tokens to secure httpOnly cookies + CSRF protection (if desired).
- Add refresh-token revocation/rotation store (Redis/DB).
- Add rate limiting on auth endpoints.
- Enforce email verification before sensitive actions in production.
- Add MFA for admins (future phase).
