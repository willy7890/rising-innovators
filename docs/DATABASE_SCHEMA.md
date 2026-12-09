# Database Schema (Summary)

The platform uses PostgreSQL with normalized tables. Key entities:

## Identity & Access
- **users**: id, email, full_name, hashed_password, is_active, is_verified, is_approved, avatar_url, timestamps
- **profiles**: user_id (FK), bio, headline, skills, interests, location, website, github_username, linkedin_url
- **roles**: id, name, description, is_system
- **permissions**: id, code, description
- **role_permissions**: role_id, permission_id (unique pair)
- **user_roles**: user_id, role_id (unique pair)

## Attendance
- **sessions**: title, description, session_type, location_name, lat/lng, radius_meters, start/end, is_open, qr_token, attendance_code, created_by
- **attendance_records**: session_id, user_id, status, check_in_method, check_in_time, check_in_lat/lng, distance_meters, verified_by, notes (unique session_id+user_id)

## Learning
- **assignments**: title, description, instructions, due_date, max_score, priority, status, target_type, created_by
- **assignment_targets**: assignment_id, user_id/group_name
- **submissions**: assignment_id, user_id, version, status, description, github_url, submitted_at
- **submission_files**: submission_id, file_name, file_path, file_type, file_size, uploaded_by
- **review_criteria**: assignment_id, title, max_points, weight
- **submission_reviews**: submission_id, reviewer_id, status, score, feedback
- **review_scores**: review_id, criteria_id, score, comment

## Projects
- **projects**: name, slug, description, visibility, status, tech_stack, github_repo_url, owner_id
- **project_members**: project_id, user_id, role (unique pair)
- **project_invitations**: project_id, invited_user_id, invited_by, role, status, message
- **repositories**: project_id, provider, repo_url, name, is_private
- **project_issues**: project_id, title, description, status, priority, created_by, assigned_to

## Community
- **discussions**: title, content, category, author_id, is_pinned
- **questions**: title, body, tags, category, author_id, accepted_answer_id, views_count
- **answers**: question_id, body, author_id, is_accepted
- **votes**: user_id, target_type, target_id, value (unique user+target)

## Messaging & Notifications
- **conversations**: type, title, reference_id, created_by
- **conversation_members**: conversation_id, user_id, last_read_at
- **messages**: conversation_id, sender_id, content, message_type, reply_to_id
- **attachments**: message_id, file metadata
- **notifications**: user_id, type, title, message, link, is_read

## System
- **audit_logs**: actor_id, action, resource_type, resource_id, details, ip_address
- **system_settings**: key, value
- **events**: title, description, start/end, created_by
- **achievements**, **member_achievements**

## ERD (Mermaid)
```mermaid
erDiagram
  USERS ||--|| PROFILES : has
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : contains
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : granted
  USERS ||--o{ SESSIONS : creates
  SESSIONS ||--o{ ATTENDANCE_RECORDS : has
  USERS ||--o{ ATTENDANCE_RECORDS : checks_in
  USERS ||--o{ ASSIGNMENTS : creates
  ASSIGNMENTS ||--o{ SUBMISSIONS : receives
  USERS ||--o{ SUBMISSIONS : submits
  SUBMISSIONS ||--o{ SUBMISSION_FILES : includes
  SUBMISSIONS ||--o{ SUBMISSION_REVIEWS : reviewed_by
  USERS ||--o{ PROJECTS : owns
  PROJECTS ||--o{ PROJECT_MEMBERS : has
  PROJECTS ||--o{ PROJECT_INVITATIONS : invites
  PROJECTS ||--o{ REPOSITORIES : links
  PROJECTS ||--o{ PROJECT_ISSUES : tracks
  USERS ||--o{ QUESTIONS : asks
  QUESTIONS ||--o{ ANSWERS : has
  USERS ||--o{ ANSWERS : writes
  CONVERSATIONS ||--o{ CONVERSATION_MEMBERS : includes
  CONVERSATIONS ||--o{ MESSAGES : contains
  USERS ||--o{ MESSAGES : sends
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AUDIT_LOGS : acts
```
