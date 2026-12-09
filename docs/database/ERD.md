# ERD - Rising Innovators Hub

```mermaid
erDiagram
  USERS {
    string id PK
    string email UK
    string full_name
    string hashed_password
    bool is_active
    bool is_verified
    bool is_approved
    datetime created_at
  }
  PROFILES {
    string id PK
    string user_id FK
    string headline
    text bio
    string skills
    string github_username
  }
  ROLES {
    string id PK
    string name UK
    bool is_system
  }
  PERMISSIONS {
    string id PK
    string code UK
  }
  USER_ROLES {
    string id PK
    string user_id FK
    string role_id FK
  }
  ROLE_PERMISSIONS {
    string id PK
    string role_id FK
    string permission_id FK
  }
  SESSIONS {
    string id PK
    string title
    datetime start_time
    datetime end_time
    float latitude
    float longitude
    int radius_meters
    string qr_token
    string attendance_code
    bool is_open
    string created_by FK
  }
  ATTENDANCE_RECORDS {
    string id PK
    string session_id FK
    string user_id FK
    string status
    string check_in_method
    datetime check_in_time
  }
  ASSIGNMENTS {
    string id PK
    string title
    text instructions
    datetime due_date
    int max_score
    string status
    string created_by FK
  }
  SUBMISSIONS {
    string id PK
    string assignment_id FK
    string user_id FK
    int version
    string status
    string github_url
  }
  SUBMISSION_FILES {
    string id PK
    string submission_id FK
    string file_name
    string file_path
  }
  SUBMISSION_REVIEWS {
    string id PK
    string submission_id FK
    string reviewer_id FK
    string status
    float score
    text feedback
  }
  PROJECTS {
    string id PK
    string name
    string slug UK
    string visibility
    string status
    string owner_id FK
  }
  PROJECT_MEMBERS {
    string id PK
    string project_id FK
    string user_id FK
    string role
  }
  PROJECT_INVITATIONS {
    string id PK
    string project_id FK
    string invited_user_id FK
    string invited_by FK
    string status
  }
  REPOSITORIES {
    string id PK
    string project_id FK
    string provider
    string repo_url
  }
  QUESTIONS {
    string id PK
    string title
    text body
    string author_id FK
    string accepted_answer_id FK
  }
  ANSWERS {
    string id PK
    string question_id FK
    string author_id FK
    text body
    bool is_accepted
  }
  CONVERSATIONS {
    string id PK
    string type
    string reference_id
    string created_by FK
  }
  CONVERSATION_MEMBERS {
    string id PK
    string conversation_id FK
    string user_id FK
  }
  MESSAGES {
    string id PK
    string conversation_id FK
    string sender_id FK
    text content
  }
  NOTIFICATIONS {
    string id PK
    string user_id FK
    string type
    string title
    bool is_read
  }
  AUDIT_LOGS {
    string id PK
    string actor_id FK
    string action
    string resource_type
    string resource_id
  }

  USERS ||--|| PROFILES : has
  USERS ||--o{ USER_ROLES : has
  ROLES ||--o{ USER_ROLES : assigned
  ROLES ||--o{ ROLE_PERMISSIONS : has
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : mapped
  USERS ||--o{ SESSIONS : creates
  SESSIONS ||--o{ ATTENDANCE_RECORDS : records
  USERS ||--o{ ATTENDANCE_RECORDS : marks
  USERS ||--o{ ASSIGNMENTS : creates
  ASSIGNMENTS ||--o{ SUBMISSIONS : receives
  USERS ||--o{ SUBMISSIONS : submits
  SUBMISSIONS ||--o{ SUBMISSION_FILES : contains
  SUBMISSIONS ||--o{ SUBMISSION_REVIEWS : reviewed
  USERS ||--o{ SUBMISSION_REVIEWS : reviews
  USERS ||--o{ PROJECTS : owns
  PROJECTS ||--o{ PROJECT_MEMBERS : includes
  PROJECTS ||--o{ PROJECT_INVITATIONS : invites
  PROJECTS ||--o{ REPOSITORIES : links
  USERS ||--o{ QUESTIONS : asks
  QUESTIONS ||--o{ ANSWERS : has
  USERS ||--o{ ANSWERS : answers
  CONVERSATIONS ||--o{ CONVERSATION_MEMBERS : has
  CONVERSATIONS ||--o{ MESSAGES : contains
  USERS ||--o{ MESSAGES : sends
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AUDIT_LOGS : performs
```
