# Project Collaboration

## Features
- Members create projects with visibility (`public`, `private`, `unlisted`), status, tech stack, and GitHub repo link.
- Project owners/maintainers can invite members by user ID.
- Invitees accept/decline invitations.
- Project members and roles are stored (`owner`, `maintainer`, `developer`, `reviewer`, `viewer`).
- Projects can link external repositories (GitHub/external URL) and track basic metadata.
- Project issues can be created/listed.

## Key Endpoints
- `POST /api/v1/projects` create
- `GET /api/v1/projects` list visible projects
- `GET /api/v1/projects/public` public listing
- `POST /api/v1/projects/{id}/invitations` invite
- `GET /api/v1/projects/invitations/my` my invitations
- `POST /api/v1/projects/invitations/{id}/accept|decline`
- `GET/POST /api/v1/projects/{id}/repositories`
- `GET/POST /api/v1/projects/{id}/issues`

## GitHub Integration
- The platform supports linking GitHub repository URLs to projects.
- OAuth/sync integration points are configured via env (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI`).
- Full GitHub OAuth import/sync requires GitHub app credentials to be configured (not fabricated in this environment).
- Native Git hosting is **not** implemented; this phase uses external repository links safely.

## Permissions
- Public projects are viewable publicly.
- Private projects require owner/admin/membership.
- Updates/invitations/repo linking restricted to owner/admin/maintainer.
