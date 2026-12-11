from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect, Query, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List, Optional
from datetime import datetime, timezone
import json

from app.core.database import get_db
from app.core.deps import get_current_active_user, require_roles
from app.core.security import decode_token
from app.models.user import User, UserRole, Role
from app.models.notification import Notification, NotificationPreference
from app.schemas.entities import NotificationOut, AnnouncementRequest, NotificationPreferenceIn
from app.services.notify import create_notification, push_notification
from app.services.realtime import notification_manager
from app.services.storage import avatar_url_for

router = APIRouter()

def _pref(db, user_id):
    p = db.query(NotificationPreference).filter(NotificationPreference.user_id == user_id).first()
    if not p:
        p = NotificationPreference(user_id=user_id); db.add(p); db.commit(); db.refresh(p)
    cats = None
    if p.categories:
        try: cats = json.loads(p.categories)
        except Exception: cats = None
    return {"popup_enabled": p.popup_enabled, "sound_enabled": p.sound_enabled, "show_previews": p.show_previews, "categories": cats}

def _notification_out(db, n: Notification) -> NotificationOut:
    out = NotificationOut.model_validate(n)
    if n.actor_id:
        actor = db.query(User).filter(User.id == n.actor_id).first()
        if actor:
            out.actor_name = actor.full_name
            out.actor_avatar_url = avatar_url_for(actor)
    # Backfill conversation link for legacy message notifications.
    if out.type == "message" and not out.conversation_id and n.link and "?c=" in n.link:
        out.conversation_id = n.link.split("?c=", 1)[1].split("&")[0] or None
    return out


@router.get("", response_model=List[NotificationOut], include_in_schema=False)
@router.get("/", response_model=List[NotificationOut])
def list_notifications(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    items = db.query(Notification).filter(Notification.user_id == current_user.id).order_by(Notification.created_at.desc()).limit(200).all()
    return [_notification_out(db, n) for n in items]

@router.get("/unread-count")
def unread_count(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    count = db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == False).count()  # noqa: E712
    msg_count = db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == False, Notification.type == "message").count()  # noqa: E712
    return {"count": count, "message_count": msg_count}

@router.get("/counts")
def counts(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    rows = (db.query(Notification.type, func.count(Notification.id))
        .filter(Notification.user_id == current_user.id, Notification.is_read == False)
        .group_by(Notification.type).all())  # noqa: E712
    by_type = {t: c for t, c in rows}
    return {"total": sum(by_type.values()), "by_type": by_type}

@router.get("/preferences")
def get_prefs(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return _pref(db, current_user.id)

@router.patch("/preferences")
def update_prefs(payload: NotificationPreferenceIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(NotificationPreference).filter(NotificationPreference.user_id == current_user.id).first()
    if not p: p = NotificationPreference(user_id=current_user.id); db.add(p)
    if payload.popup_enabled is not None: p.popup_enabled = payload.popup_enabled
    if payload.sound_enabled is not None: p.sound_enabled = payload.sound_enabled
    if payload.show_previews is not None: p.show_previews = payload.show_previews
    if payload.categories is not None: p.categories = json.dumps(payload.categories)
    db.commit()
    return _pref(db, current_user.id)

@router.post("/announcements")
async def create_announcement(payload: AnnouncementRequest, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN", "COORDINATOR"))):
    title = (payload.title or "").strip(); message = (payload.message or "").strip()
    if not title or not message: raise HTTPException(400, "Title and message are required")
    if payload.target == "all":
        targets = db.query(User).filter(User.is_deleted == False, User.is_active == True).all()  # noqa: E712
    elif payload.target == "role":
        if not payload.role: raise HTTPException(400, "Role is required for role announcements")
        role = db.query(Role).filter(Role.name == payload.role.upper()).first()
        if not role: raise HTTPException(400, "Invalid role")
        uids = [ur.user_id for ur in db.query(UserRole).filter(UserRole.role_id == role.id).all()]
        targets = [u for u in (_ for _ in [db.query(User).filter(User.id == i).first() for i in uids]) if u]
    elif payload.target == "users":
        if not payload.user_ids: raise HTTPException(400, "Select at least one member")
        targets = [u for u in (db.query(User).filter(User.id == i).first() for i in payload.user_ids) if u]
    else:
        raise HTTPException(400, "Invalid announcement target")
    targets = [u for u in targets if u.id != current_user.id]
    created = []
    for u in targets:
        n = create_notification(db, user_id=u.id, type="announcement", title=title, message=message,
                                link=payload.link or "/dashboard/notifications", actor_id=current_user.id)
        created.append((u.id, n))
    db.commit()
    for uid, n in created:
        await push_notification(uid, type="announcement", title=title, message=message, link=n.link, actor_id=current_user.id, notif_id=n.id, created_at=n.created_at)
    return {"message": f"Announcement sent to {len(created)} members", "count": len(created)}

@router.post("/{notification_id}/read")
def mark_read(notification_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    n = db.query(Notification).filter(Notification.id == notification_id, Notification.user_id == current_user.id).first()
    if n:
        n.is_read = True; n.read_at = datetime.now(timezone.utc); db.commit()
    return {"message": "ok"}

@router.post("/read-all")
def mark_all_read(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == False).update({"is_read": True, "read_at": datetime.now(timezone.utc)})  # noqa: E712
    db.commit()
    return {"message": "ok"}

@router.delete("/{notification_id}")
def delete_notification(notification_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    n = db.query(Notification).filter(Notification.id == notification_id, Notification.user_id == current_user.id).first()
    if not n: raise HTTPException(404, "Notification not found")
    db.delete(n); db.commit()
    return {"message": "ok"}

@router.websocket("/ws")
async def notifications_ws(websocket: WebSocket, token: str | None = Query(None)):
    # Accept first so auth failures produce a clean websocket close (1008) instead
    # of an HTTP 403 handshake rejection. Token is accepted via query param
    # (legacy) or via an initial auth message (preferred, keeps token out of URLs/logs).
    await websocket.accept()
    auth_token = token
    if not auth_token:
        try:
            import asyncio
            first = await asyncio.wait_for(websocket.receive_text(), timeout=10)
            obj = json.loads(first)
            if isinstance(obj, dict) and obj.get("type") == "auth":
                auth_token = obj.get("token")
        except Exception:
            try:
                await websocket.close(code=1008)
            except Exception:
                pass
            return
    from app.services.realtime import ws_auth_user_id
    user_id = ws_auth_user_id(auth_token)
    if not user_id:
        try:
            await websocket.close(code=1008)
        except Exception:
            pass
        return
    notification_manager.active.setdefault(user_id, set()).add(websocket)
    # Immediate unread sync so badges are correct right after (re)connect.
    try:
        from app.api.v1.endpoints.messages import _unread_summary
        from app.core.database import SessionLocal

        _db = SessionLocal()
        try:
            _s = _unread_summary(_db, user_id)
        finally:
            _db.close()
        await websocket.send_json({
            "type": "unread_counts", "total_unread": _s["total_unread"],
            "conversations": [{"conversation_id": r["conversation_id"], "unread_count": r["unread_count"]} for r in _s["conversations"]],
        })
    except Exception:
        pass
    try:
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text("pong")
            else:
                try:
                    obj = json.loads(data)
                    if isinstance(obj, dict) and obj.get("type") == "ping":
                        await websocket.send_json({"type": "pong"})
                except Exception:
                    pass
    except WebSocketDisconnect:
        notification_manager.disconnect(user_id, websocket)
    except Exception:
        notification_manager.disconnect(user_id, websocket)
