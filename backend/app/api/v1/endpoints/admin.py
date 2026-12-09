from fastapi import APIRouter, Depends, Body
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import Optional

from app.core.database import get_db
from app.core.deps import require_roles
from app.models.user import User, Role
from app.models.attendance import Session as AttendanceSession, AttendanceRecord
from app.models.learning import Assignment, Submission
from app.models.project import Project
from app.models.community import Question, Discussion
from app.models.notification import AuditLog, SystemSetting
from app.services.notify import audit

router = APIRouter()


@router.get("/stats")
def stats(db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN", "COORDINATOR"))):
    total_members = db.query(func.count(User.id)).filter(User.is_deleted == False).scalar()  # noqa: E712
    active_members = db.query(func.count(User.id)).filter(User.is_deleted == False, User.is_active == True, User.is_approved == True).scalar()  # noqa: E712
    pending_members = db.query(func.count(User.id)).filter(User.is_deleted == False, User.is_approved == False).scalar()  # noqa: E712
    total_projects = db.query(func.count(Project.id)).filter(Project.is_deleted == False).scalar()  # noqa: E712
    public_projects = db.query(func.count(Project.id)).filter(Project.is_deleted == False, Project.visibility == "public").scalar()  # noqa: E712
    total_sessions = db.query(func.count(AttendanceSession.id)).filter(AttendanceSession.is_deleted == False).scalar()  # noqa: E712
    total_assignments = db.query(func.count(Assignment.id)).filter(Assignment.is_deleted == False).scalar()  # noqa: E712
    pending_submissions = db.query(func.count(Submission.id)).filter(Submission.status.in_(["submitted", "under_review"])).scalar()
    total_questions = db.query(func.count(Question.id)).filter(Question.is_deleted == False).scalar()  # noqa: E712
    total_discussions = db.query(func.count(Discussion.id)).filter(Discussion.is_deleted == False).scalar()  # noqa: E712
    attendance_present = db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.status == "present").scalar()
    attendance_late = db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.status == "late").scalar()
    recent_logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(8).all()
    return {
        "total_members": total_members,
        "active_members": active_members,
        "pending_members": pending_members,
        "total_projects": total_projects,
        "public_projects": public_projects,
        "total_sessions": total_sessions,
        "total_assignments": total_assignments,
        "pending_submissions": pending_submissions,
        "total_questions": total_questions,
        "total_discussions": total_discussions,
        "attendance_present": attendance_present,
        "attendance_late": attendance_late,
        "recent_activity": [
            {
                "id": l.id,
                "action": l.action,
                "resource_type": l.resource_type,
                "resource_id": l.resource_id,
                "created_at": l.created_at,
            }
            for l in recent_logs
        ],
    }


@router.get("/audit-logs")
def audit_logs(db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(200).all()
    return [
        {
            "id": l.id, "actor_id": l.actor_id, "action": l.action, "resource_type": l.resource_type,
            "resource_id": l.resource_id, "details": l.details, "created_at": l.created_at
        } for l in logs
    ]


@router.get("/settings")
def get_settings(db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    settings = db.query(SystemSetting).all()
    return [{"key": s.key, "value": s.value, "description": s.description} for s in settings]


@router.put("/settings/{key}")
def update_setting(
    key: str,
    value: Optional[str] = None,
    payload: Optional[dict] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("SUPER_ADMIN", "ADMIN")),
):
    # Accept either query param (?value=...) or JSON body {"value": "..."} / "..."
    resolved = value
    if resolved is None and isinstance(payload, dict):
        resolved = payload.get("value")
    if resolved is None and isinstance(payload, str):
        resolved = payload
    if resolved is None:
        # keep compatibility with empty string
        resolved = ""
    s = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if not s:
        s = SystemSetting(key=key, value=str(resolved))
        db.add(s)
    else:
        s.value = str(resolved)
    audit(db, actor_id=current_user.id, action="settings.updated", resource_type="setting", resource_id=s.id, details=f"{key}={resolved}")
    db.commit()
    return {"key": key, "value": s.value}
