from sqlalchemy.orm import Session
from app.models.notification import Notification, AuditLog
from typing import Optional


def create_notification(db: Session, *, user_id: str, type: str, title: str, message: str, link: Optional[str] = None, actor_id: Optional[str] = None) -> Notification:
    n = Notification(user_id=user_id, type=type, title=title, message=message, link=link, actor_id=actor_id)
    db.add(n)
    return n


async def push_notification(user_id: str, *, type: str, title: str, message: str, link: Optional[str] = None, actor_id: Optional[str] = None, notif_id: Optional[str] = None, created_at=None):
    """Best-effort realtime push (DB record remains source of truth if offline)."""
    try:
        from app.services.realtime import notification_manager
        from datetime import datetime, timezone
        await notification_manager.send_to_user(user_id, {
            "type": "notification",
            "notification": {
                "id": notif_id, "type": type, "title": title, "message": message,
                "link": link, "actor_id": actor_id, "is_read": False,
                "created_at": (created_at.isoformat() if hasattr(created_at, "isoformat") else (created_at or datetime.now(timezone.utc).isoformat())),
            },
        })
    except Exception:
        pass


def audit(db: Session, *, actor_id: Optional[str], action: str, resource_type: str, resource_id: Optional[str] = None, details: Optional[str] = None, ip_address: Optional[str] = None) -> AuditLog:
    log = AuditLog(actor_id=actor_id, action=action, resource_type=resource_type, resource_id=resource_id, details=details, ip_address=ip_address)
    db.add(log)
    return log
