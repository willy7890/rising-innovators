from sqlalchemy.orm import Session
from sqlalchemy import text
from app.models.user import Role, Permission, RolePermission, User, UserRole, Profile
from app.models.notification import SystemSetting, Achievement
from app.core.security import get_password_hash
from app.core.config import settings


DEFAULT_PERMISSIONS = [
    ("users:read", "View users"),
    ("users:manage", "Manage users"),
    ("roles:manage", "Manage roles and permissions"),
    ("sessions:manage", "Manage sessions"),
    ("attendance:manage", "Manage attendance"),
    ("assignments:manage", "Manage assignments"),
    ("submissions:review", "Review submissions"),
    ("projects:manage", "Manage projects"),
    ("community:moderate", "Moderate community"),
    ("messages:moderate", "Moderate messages"),
    ("settings:manage", "Manage system settings"),
    ("reports:view", "View reports and analytics"),
    ("audit:view", "View audit logs"),
]

DEFAULT_ROLES = {
    "SUPER_ADMIN": [p[0] for p in DEFAULT_PERMISSIONS],
    "ADMIN": [
        "users:read", "users:manage", "sessions:manage", "attendance:manage",
        "assignments:manage", "submissions:review", "projects:manage",
        "community:moderate", "messages:moderate", "reports:view", "audit:view",
    ],
    "COORDINATOR": ["users:read", "sessions:manage", "attendance:manage", "reports:view"],
    "REVIEWER": ["submissions:review", "users:read"],
    "MODERATOR": ["community:moderate", "messages:moderate", "users:read"],
    "MEMBER": [],
}

DEFAULT_SETTINGS = [
    ("require_admin_approval", "true", "Require admin approval for new member registrations"),
    ("allow_public_registration", "true", "Allow public registration"),
    ("platform_name", "Rising Innovators Hub", "Platform display name"),
]

DEFAULT_ACHIEVEMENTS = [
    ("active_innovator", "Active Innovator", "Participated actively in the community", "Sparkles"),
    ("consistent_participant", "Consistent Participant", "Maintained strong attendance", "CalendarCheck"),
    ("project_contributor", "Project Contributor", "Contributed to projects", "GitBranch"),
    ("problem_solver", "Problem Solver", "Provided accepted answers in the community", "Lightbulb"),
    ("community_helper", "Community Helper", "Helped others through discussions and answers", "HeartHandshake"),
]


def ensure_schema(db: Session) -> None:
    """Best-effort additive schema updates for existing dev DBs (no destructive changes)."""
    stmts = [
        ("users", "ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_number VARCHAR(30)", "ALTER TABLE users ADD COLUMN phone_number VARCHAR(30)"),
        ("users", "ALTER TABLE users ADD COLUMN IF NOT EXISTS department VARCHAR(120)", "ALTER TABLE users ADD COLUMN department VARCHAR(120)"),
        ("sessions", "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS qr_expires_at TIMESTAMPTZ", "ALTER TABLE sessions ADD COLUMN qr_expires_at TIMESTAMP"),
        ("sessions", "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS attendance_mode VARCHAR(20) DEFAULT 'physical'", "ALTER TABLE sessions ADD COLUMN attendance_mode VARCHAR(20) DEFAULT 'physical'"),
        ("sessions", "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS attendance_code_expires_at TIMESTAMPTZ", "ALTER TABLE sessions ADD COLUMN attendance_code_expires_at TIMESTAMP"),
        ("conversations", "ALTER TABLE conversations ADD COLUMN IF NOT EXISTS group_avatar_url VARCHAR(500)", "ALTER TABLE conversations ADD COLUMN group_avatar_url VARCHAR(500)"),
        ("conversations", "ALTER TABLE conversations ADD COLUMN IF NOT EXISTS description TEXT", "ALTER TABLE conversations ADD COLUMN description TEXT"),
        ("conversation_members", "ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE", "ALTER TABLE conversation_members ADD COLUMN is_admin BOOLEAN DEFAULT 0"),
        ("conversation_members", "ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS is_muted BOOLEAN DEFAULT FALSE", "ALTER TABLE conversation_members ADD COLUMN is_muted BOOLEAN DEFAULT 0"),
        ("conversation_members", "ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS archived BOOLEAN DEFAULT FALSE", "ALTER TABLE conversation_members ADD COLUMN archived BOOLEAN DEFAULT 0"),
        ("conversation_members", "ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN DEFAULT FALSE", "ALTER TABLE conversation_members ADD COLUMN is_favorite BOOLEAN DEFAULT 0"),
        ("conversation_members", "ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS pinned BOOLEAN DEFAULT FALSE", "ALTER TABLE conversation_members ADD COLUMN pinned BOOLEAN DEFAULT 0"),
        ("messages", "ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT FALSE", "ALTER TABLE messages ADD COLUMN is_pinned BOOLEAN DEFAULT 0"),
        ("notifications", "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_id VARCHAR(36)", "ALTER TABLE notifications ADD COLUMN actor_id VARCHAR(36)"),
        ("notifications", "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS conversation_id VARCHAR(36)", "ALTER TABLE notifications ADD COLUMN conversation_id VARCHAR(36)"),
        ("notifications", "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS source_message_id VARCHAR(36)", "ALTER TABLE notifications ADD COLUMN source_message_id VARCHAR(36)"),
        ("submission_files", "ALTER TABLE submission_files ADD COLUMN IF NOT EXISTS storage_backend VARCHAR(20) DEFAULT 'local'", "ALTER TABLE submission_files ADD COLUMN storage_backend VARCHAR(20) DEFAULT 'local'"),
        ("submission_files", "ALTER TABLE submission_files ADD COLUMN IF NOT EXISTS storage_key VARCHAR(500)", "ALTER TABLE submission_files ADD COLUMN storage_key VARCHAR(500)"),
        ("attachments", "ALTER TABLE attachments ADD COLUMN IF NOT EXISTS storage_backend VARCHAR(20) DEFAULT 'local'", "ALTER TABLE attachments ADD COLUMN storage_backend VARCHAR(20) DEFAULT 'local'"),
        ("attachments", "ALTER TABLE attachments ADD COLUMN IF NOT EXISTS storage_key VARCHAR(500)", "ALTER TABLE attachments ADD COLUMN storage_key VARCHAR(500)"),
    ]
    for _tbl, sql, fallback in stmts:
        try:
            db.execute(text(sql)); db.commit()
        except Exception:
            db.rollback()
            try:
                db.execute(text(fallback)); db.commit()
            except Exception:
                db.rollback()


def bootstrap(db: Session) -> None:
    ensure_schema(db)
    # Permissions
    perm_map = {}
    for code, desc in DEFAULT_PERMISSIONS:
        perm = db.query(Permission).filter(Permission.code == code).first()
        if not perm:
            perm = Permission(code=code, description=desc)
            db.add(perm)
            db.flush()
        perm_map[code] = perm

    # Roles
    role_map = {}
    for role_name, codes in DEFAULT_ROLES.items():
        role = db.query(Role).filter(Role.name == role_name).first()
        if not role:
            role = Role(name=role_name, description=f"System role: {role_name}", is_system=True)
            db.add(role)
            db.flush()
        role_map[role_name] = role
        # sync permissions
        existing = {rp.permission.code for rp in role.role_permissions}
        for code in codes:
            if code not in existing and code in perm_map:
                db.add(RolePermission(role_id=role.id, permission_id=perm_map[code].id))
    db.flush()

    # Settings
    for key, value, desc in DEFAULT_SETTINGS:
        if not db.query(SystemSetting).filter(SystemSetting.key == key).first():
            db.add(SystemSetting(key=key, value=value, description=desc))

    # Achievements
    for code, name, desc, icon in DEFAULT_ACHIEVEMENTS:
        if not db.query(Achievement).filter(Achievement.code == code).first():
            db.add(Achievement(code=code, name=name, description=desc, icon=icon))

    # Super admin
    admin_email = settings.FIRST_SUPERUSER_EMAIL.lower().strip()
    admin = db.query(User).filter(User.email == admin_email).first()
    if not admin:
        admin = User(
            email=admin_email,
            full_name=settings.FIRST_SUPERUSER_NAME,
            hashed_password=get_password_hash(settings.FIRST_SUPERUSER_PASSWORD),
            is_active=True,
            is_verified=True,
            is_approved=True,
        )
        db.add(admin)
        db.flush()
        db.add(Profile(user_id=admin.id, headline="Platform Administrator"))
        db.add(UserRole(user_id=admin.id, role_id=role_map["SUPER_ADMIN"].id))
    else:
        # ensure super admin role
        has_sa = any(ur.role and ur.role.name == "SUPER_ADMIN" for ur in admin.user_roles)
        if not has_sa:
            db.add(UserRole(user_id=admin.id, role_id=role_map["SUPER_ADMIN"].id))

    db.commit()
