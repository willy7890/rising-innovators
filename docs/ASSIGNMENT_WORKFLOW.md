# Assignment Workflow

## Roles
- **Admin/Coordinator:** create and manage assignments
- **Member:** view assignments, submit work, resubmit
- **Reviewer/Admin:** review submissions, give feedback, score, change status

## Workflow
1. Admin creates assignment (`/admin/assignments` or `POST /api/v1/assignments`).
2. Assignment appears in member dashboard (`/dashboard/assignments`).
3. Member opens assignment, writes description, adds GitHub URL, uploads file(s).
4. Member saves draft or submits (`POST /api/v1/assignments/{id}/submissions`).
5. File uploads attach to submission (`POST /api/v1/assignments/submissions/{id}/files`).
6. Reviewer sees pending submissions (`/dashboard/reviews`).
7. Reviewer opens submission, reviews files/links, assigns score and feedback (`POST /api/v1/assignments/submissions/{id}/review`).
8. Member receives notification and sees status.
9. If resubmission required, member submits a new version.

## Submission Statuses
`draft`, `submitted`, `under_review`, `approved`, `needs_improvement`, `resubmission_required`, `rejected`

## Data Stored Per Review
- reviewer_id, submission_id, status, score, feedback, timestamp
- optional per-criteria scores (`review_scores` table)

## Notes
- File uploads validated (type/size limit 10MB).
- Submissions are versioned per member per assignment.
- Notifications are created on assignment publish and review.
