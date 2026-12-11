from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, Query, UploadFile, File, Form, Request
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime, timezone, timedelta
import json, os
from collections import Counter

from app.core.database import get_db
from app.core.deps import get_current_active_user
from app.core.security import decode_token
from app.core.config import settings
from app.models.user import User
from app.models.messaging import Conversation, ConversationMember, Message, MessageAttachment, MessageReaction, MessageReadReceipt
from app.schemas.entities import (ConversationCreate, ConversationOut, MessageCreate, MessageOut, ConversationUpdate,
    MemberIdsRequest, MessageEdit, ReactionRequest, ForwardRequest, MemberSettingsRequest, ReactionOut)
from app.services.notify import audit, create_notification, push_notification
from app.services.realtime import chat_manager, notification_manager
from app.services.storage import save_upload, serve_stored, avatar_url_for, public_url_for_stored, CHAT_IMAGE_EXTENSIONS, CHAT_VIDEO_EXTENSIONS, CHAT_AUDIO_EXTENSIONS, CHAT_DOC_EXTENSIONS, MAX_CHAT_MEDIA_SIZE
from app.models.notification import Notification

router = APIRouter()

def _user(db, uid):
    return db.query(User).filter(User.id == uid).first()

def _member_out(db, m: ConversationMember):
    u = _user(db, m.user_id)
    return {"user_id": m.user_id, "full_name": u.full_name if u else None, "avatar_url": avatar_url_for(u) if u else None,
            "is_admin": bool(getattr(m, "is_admin", False)), "is_online": m.user_id in chat_manager.active}


def _unread_count(db, conversation_id: str, user_id: str) -> int:
    """Unread = others' non-deleted messages after the member's last_read_at."""
    mem = db.query(ConversationMember).filter(
        ConversationMember.conversation_id == conversation_id,
        ConversationMember.user_id == user_id,
    ).first()
    if not mem:
        return 0
    q = db.query(Message).filter(
        Message.conversation_id == conversation_id,
        Message.sender_id != user_id,
        Message.is_deleted == False,  # noqa: E712
    )
    if mem.last_read_at:
        lr = mem.last_read_at
        if lr.tzinfo is None:
            lr = lr.replace(tzinfo=timezone.utc)
        q = q.filter(Message.created_at > lr)
    return q.count()


def _unread_summary(db, user_id: str) -> dict:
    """Per-conversation + total unread counts for one user (DB is truth)."""
    convs = (
        db.query(Conversation)
        .join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
        .filter(ConversationMember.user_id == user_id)
        .all()
    )
    rows = []
    total = 0
    for c in convs:
        mem = next((m for m in c.members if m.user_id == user_id), None)
        if mem and getattr(mem, "archived", False):
            continue
        n = _unread_count(db, c.id, user_id)
        if n <= 0:
            continue
        total += n
        unread_q = db.query(Message).filter(
            Message.conversation_id == c.id, Message.sender_id != user_id, Message.is_deleted == False)  # noqa: E712
        if mem.last_read_at:
            lr = mem.last_read_at
            if lr.tzinfo is None:
                lr = lr.replace(tzinfo=timezone.utc)
            unread_q = unread_q.filter(Message.created_at > lr)
        last_unread = unread_q.order_by(Message.created_at.desc()).first()
        rows.append({
            "conversation_id": c.id,
            "type": c.type,
            "title": c.title,
            "unread_count": n,
            "last_message": last_unread.content if last_unread else None,
            "last_message_at": last_unread.created_at if last_unread else None,
            "sender_id": last_unread.sender_id if last_unread else None,
        })
    rows.sort(key=lambda r: r["last_message_at"] or r["conversation_id"], reverse=True)
    return {"total_unread": total, "conversations": rows}


async def _push_unread(user_id: str, conversation_id: str | None = None) -> None:
    """Push fresh unread counts (requires no open DB session ideally; caller
    may pass counts). Kept best-effort: clients also poll as a fallback."""
    try:
        from app.core.database import SessionLocal

        db = SessionLocal()
        try:
            summary = _unread_summary(db, user_id)
        finally:
            db.close()
        payload = {
            "type": "unread_counts",
            "conversation_id": conversation_id,
            "total_unread": summary["total_unread"],
            "conversations": [
                {"conversation_id": r["conversation_id"], "unread_count": r["unread_count"]} for r in summary["conversations"]
            ],
        }
        await chat_manager.send_to_user(user_id, payload)
        await notification_manager.send_to_user(user_id, payload)
    except Exception:
        pass

def _conv_out(db, c: Conversation, current_user_id: str) -> ConversationOut:
    membership = next((m for m in c.members if m.user_id == current_user_id), None)
    unread = 0
    if membership and membership.last_read_at:
        lr = membership.last_read_at
        if lr.tzinfo is None: lr = lr.replace(tzinfo=timezone.utc)
        unread = db.query(Message).filter(Message.conversation_id == c.id, Message.sender_id != current_user_id,
            Message.is_deleted == False, Message.created_at > lr).count()  # noqa: E712
    elif membership:
        unread = db.query(Message).filter(Message.conversation_id == c.id, Message.sender_id != current_user_id, Message.is_deleted == False).count()  # noqa: E712
    last = db.query(Message).filter(Message.conversation_id == c.id, Message.is_deleted == False).order_by(Message.created_at.desc()).first()  # noqa: E712
    return ConversationOut(id=c.id, type=c.type, title=c.title, reference_id=c.reference_id, created_by=c.created_by,
        created_at=c.created_at, group_avatar_url=public_url_for_stored(getattr(c, "group_avatar_url", None)), description=getattr(c, "description", None),
        members=[_member_out(db, m) for m in c.members], unread_count=unread,
        is_muted=bool(getattr(membership, "is_muted", False)) if membership else False,
        archived=bool(getattr(membership, "archived", False)) if membership else False,
        is_favorite=bool(getattr(membership, "is_favorite", False)) if membership else False,
        pinned=bool(getattr(membership, "pinned", False)) if membership else False,
        is_admin=bool(getattr(membership, "is_admin", False)) if membership else False,
        last_message=(last.content if last else None), last_message_at=(last.created_at if last else None))

def _msg_out(db, m: Message) -> MessageOut:
    reactions = []
    try:
        rows = db.query(MessageReaction).filter(MessageReaction.message_id == m.id).all()
        for emoji, cnt in Counter(r.emoji for r in rows).items():
            reactions.append(ReactionOut(emoji=emoji, count=cnt))
    except Exception:
        reactions = []
    out = MessageOut.model_validate(m)
    out.reactions = reactions
    if m.is_deleted:
        # Soft-deleted tombstone: never leak the original content/attachments/reactions.
        out.attachments = []
        out.reactions = []
    return out

def _is_member(db, cid, uid):
    return db.query(ConversationMember).filter(ConversationMember.conversation_id == cid, ConversationMember.user_id == uid).first()

def _require_admin_or_creator(db, cid, user):
    conv = db.query(Conversation).filter(Conversation.id == cid).first()
    if not conv: raise HTTPException(404, "Conversation not found")
    if conv.created_by == user.id: return conv
    mem = _is_member(db, cid, user.id)
    if mem and getattr(mem, "is_admin", False): return conv
    raise HTTPException(403, "Only group admins can perform this action")

@router.post("/conversations", response_model=ConversationOut)
def create_conversation(payload: ConversationCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    member_ids = set(payload.member_ids or []); member_ids.add(current_user.id)
    if payload.type == "direct":
        if len(member_ids) != 2: raise HTTPException(400, "Direct conversation must have exactly 2 members")
        for c in db.query(Conversation).filter(Conversation.type == "direct").all():
            if {m.user_id for m in c.members} == member_ids:
                return _conv_out(db, c, current_user.id)
    if payload.type == "group" and not (payload.title or "").strip():
        raise HTTPException(400, "Group name is required")
    conv = Conversation(type=payload.type, title=payload.title, description=getattr(payload, "description", None), group_avatar_url=getattr(payload, "group_avatar_url", None), reference_id=payload.reference_id, created_by=current_user.id)
    db.add(conv); db.flush()
    for uid in member_ids:
        if _user(db, uid):
            db.add(ConversationMember(conversation_id=conv.id, user_id=uid, is_admin=(uid == current_user.id)))
    db.commit(); db.refresh(conv)
    return _conv_out(db, conv, current_user.id)

@router.get("/conversations", response_model=List[ConversationOut])
def list_conversations(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    convs = (db.query(Conversation).join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
        .filter(ConversationMember.user_id == current_user.id).order_by(Conversation.updated_at.desc()).all())
    return [_conv_out(db, c, current_user.id) for c in convs]

@router.patch("/conversations/{conversation_id}", response_model=ConversationOut)
def update_conversation(conversation_id: str, payload: ConversationUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    conv = _require_admin_or_creator(db, conversation_id, current_user)
    if payload.title is not None: conv.title = payload.title
    if payload.group_avatar_url is not None: conv.group_avatar_url = payload.group_avatar_url
    if getattr(payload, "description", None) is not None: conv.description = payload.description
    db.commit(); db.refresh(conv)
    return _conv_out(db, conv, current_user.id)

@router.post("/conversations/{conversation_id}/members", response_model=ConversationOut)
def add_members(conversation_id: str, payload: MemberIdsRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    _require_admin_or_creator(db, conversation_id, current_user)
    for uid in payload.user_ids:
        if _user(db, uid) and not _is_member(db, conversation_id, uid):
            db.add(ConversationMember(conversation_id=conversation_id, user_id=uid))
    db.commit()
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    return _conv_out(db, conv, current_user.id)

@router.delete("/conversations/{conversation_id}/members/{user_id}")
def remove_member(conversation_id: str, user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    _require_admin_or_creator(db, conversation_id, current_user)
    mem = _is_member(db, conversation_id, user_id)
    if mem: db.delete(mem); db.commit()
    return {"message": "Member removed"}

@router.post("/conversations/{conversation_id}/leave")
def leave_conversation(conversation_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    mem = _is_member(db, conversation_id, current_user.id)
    if not mem: raise HTTPException(403, "Not a conversation member")
    db.delete(mem); db.commit()
    return {"message": "Left conversation"}

@router.patch("/conversations/{conversation_id}/members/me")
def my_member_settings(conversation_id: str, payload: MemberSettingsRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    mem = _is_member(db, conversation_id, current_user.id)
    if not mem: raise HTTPException(403, "Not a conversation member")
    if payload.is_muted is not None: mem.is_muted = payload.is_muted
    if payload.archived is not None: mem.archived = payload.archived
    if getattr(payload, "is_favorite", None) is not None: mem.is_favorite = payload.is_favorite
    if getattr(payload, "pinned", None) is not None: mem.pinned = payload.pinned
    if getattr(payload, "mark_unread", None):
        last = db.query(Message).filter(Message.conversation_id == conversation_id, Message.sender_id != current_user.id, Message.is_deleted == False).order_by(Message.created_at.desc()).first()  # noqa: E712
        if last:
            lr = last.created_at
            if lr.tzinfo is None: lr = lr.replace(tzinfo=timezone.utc)
            mem.last_read_at = lr - timedelta(seconds=1)
    db.commit()
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    return _conv_out(db, conv, current_user.id)

@router.patch("/conversations/{conversation_id}/members/{user_id}")
def set_member_admin(conversation_id: str, user_id: str, payload: MemberSettingsRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    _require_admin_or_creator(db, conversation_id, current_user)
    mem = _is_member(db, conversation_id, user_id)
    if not mem: raise HTTPException(404, "Member not found")
    if payload.is_admin is not None: mem.is_admin = payload.is_admin
    db.commit()
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    return _conv_out(db, conv, current_user.id)

@router.get("/unread-summary")
def unread_summary(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    """Total + per-conversation unread counts (nav badge, popup grouping)."""
    return _unread_summary(db, current_user.id)


from pydantic import BaseModel


class _ReadRequest(BaseModel):
    up_to_message_id: Optional[str] = None


@router.post("/conversations/{conversation_id}/read")
async def mark_conversation_read(conversation_id: str, payload: _ReadRequest | None = None, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    """Explicitly mark a conversation read for the current user.

    Called by the UI only when the user is actually viewing the open
    conversation — never on mere receipt/polling. Advances last_read_at to
    the newest message (or the given message), writes read receipts, and
    clears that conversation's message notifications.
    """
    mem = _is_member(db, conversation_id, current_user.id)
    if not mem:
        raise HTTPException(403, "Not a conversation member")
    upto = None
    if payload and payload.up_to_message_id:
        upto = db.query(Message).filter(Message.id == payload.up_to_message_id, Message.conversation_id == conversation_id).first()
    if upto is None:
        upto = (
            db.query(Message)
            .filter(Message.conversation_id == conversation_id, Message.is_deleted == False)  # noqa: E712
            .order_by(Message.created_at.desc())
            .first()
        )
    now = datetime.now(timezone.utc)
    if upto is not None:
        upto_at = upto.created_at
        if upto_at.tzinfo is None:
            upto_at = upto_at.replace(tzinfo=timezone.utc)
        mem.last_read_at = max(now, upto_at) if mem.last_read_at is None else max(
            mem.last_read_at if mem.last_read_at.tzinfo else mem.last_read_at.replace(tzinfo=timezone.utc), upto_at
        )
        # Read receipts for others' messages up to this point (bounded).
        unread_msgs = (
            db.query(Message)
            .filter(Message.conversation_id == conversation_id, Message.sender_id != current_user.id,
                    Message.is_deleted == False, Message.created_at <= upto_at)  # noqa: E712
            .order_by(Message.created_at.asc())
            .limit(500)
            .all()
        )
        for m in unread_msgs:
            exists = db.query(MessageReadReceipt).filter(MessageReadReceipt.message_id == m.id, MessageReadReceipt.user_id == current_user.id).first()
            if not exists:
                db.add(MessageReadReceipt(message_id=m.id, user_id=current_user.id, read_at=now))
    else:
        mem.last_read_at = now
    # Clear this conversation's message notifications for the user.
    db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.conversation_id == conversation_id,
        Notification.type == "message",
        Notification.is_read == False,  # noqa: E712
    ).update({"is_read": True, "read_at": now})
    db.commit()
    summary = _unread_summary(db, current_user.id)
    await _push_unread(current_user.id, conversation_id)
    return {"unread_count": 0, "total_unread": summary["total_unread"], "conversations": summary["conversations"]}


@router.get("/conversations/{conversation_id}/messages", response_model=List[MessageOut])
def list_messages(conversation_id: str, limit: int = 100, q: Optional[str] = None, before: Optional[str] = None, mark_read: bool = False, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    membership = _is_member(db, conversation_id, current_user.id)
    if not membership: raise HTTPException(403, "Not a conversation member")
    query = db.query(Message).filter(Message.conversation_id == conversation_id)
    if q: query = query.filter(Message.content.ilike(f"%{q}%"))
    if before:
        try:
            bdt = datetime.fromisoformat(before.replace("Z", "+00:00"))
            query = query.filter(Message.created_at < bdt)
        except Exception:
            pass
    msgs = list(reversed(query.order_by(Message.created_at.desc()).limit(limit).all()))
    # Fetching messages must NOT mark them read: unread state only clears via
    # the explicit POST /conversations/{id}/read when the user actually views
    # the conversation. `mark_read=true` is kept for older clients.
    if mark_read and not before:
        membership.last_read_at = datetime.now(timezone.utc)
        try:
            for m in msgs:
                if m.sender_id != current_user.id and not m.is_deleted:
                    exists = db.query(MessageReadReceipt).filter(MessageReadReceipt.message_id == m.id, MessageReadReceipt.user_id == current_user.id).first()
                    if not exists:
                        db.add(MessageReadReceipt(message_id=m.id, user_id=current_user.id, read_at=datetime.now(timezone.utc)))
        except Exception:
            pass
        db.commit()
    return [_msg_out(db, m) for m in msgs]

@router.post("/attachments/upload")
def upload_message_attachment(conversation_id: str = Form(...), file: UploadFile = File(...), db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    if not _is_member(db, conversation_id, current_user.id): raise HTTPException(403, "Not a conversation member")
    filename = file.filename or "upload"
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    ct = (file.content_type or "").lower()
    if ct.startswith("image/") or ext in CHAT_IMAGE_EXTENSIONS: allowed, kind = CHAT_IMAGE_EXTENSIONS, "image"
    elif ct.startswith("video/") or ext in CHAT_VIDEO_EXTENSIONS: allowed, kind = CHAT_VIDEO_EXTENSIONS, "video"
    elif ct.startswith("audio/") or ext in CHAT_AUDIO_EXTENSIONS or "webm" in ct: allowed, kind = CHAT_AUDIO_EXTENSIONS, "audio"
    elif ext in CHAT_DOC_EXTENSIONS: allowed, kind = CHAT_DOC_EXTENSIONS, "document"
    else: raise HTTPException(400, "File type is not allowed for chat attachments")
    # voice recordings from some browsers have no/odd extension: if audio/* and ext empty, save_upload will reject; normalize name
    if kind == "audio" and ext not in allowed:
        file.filename = (file.filename or "voice.webm")
        if "." not in file.filename: file.filename += ".webm"
    meta = save_upload(file, folder=f"chat/{conversation_id}", allowed_extensions=allowed, max_size=MAX_CHAT_MEDIA_SIZE)
    att = MessageAttachment(message_id=None, uploaded_by=current_user.id, file_name=meta["file_name"], file_path=meta["file_path"],
                            storage_backend=meta.get("storage_backend", "local"), storage_key=meta.get("storage_key"),
                            file_type=meta["file_type"], file_size=meta["file_size"])
    db.add(att); db.commit(); db.refresh(att)
    return {"id": att.id, "file_name": att.file_name, "file_path": att.file_path, "storage_backend": att.storage_backend, "storage_key": att.storage_key, "file_type": att.file_type, "file_size": att.file_size, "kind": kind}

def _resolve_user(request: Request, token: Optional[str], db: Session) -> User:
    raw = None
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        raw = auth.split(" ", 1)[1].strip()
    elif token:
        raw = token
    if not raw:
        raise HTTPException(status_code=401, detail="Not authenticated")
    payload = decode_token(raw)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = _user(db, payload.get("sub") or "")
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return user


@router.get("/attachments/{attachment_id}/download")
def download_attachment(attachment_id: str, request: Request, token: Optional[str] = Query(None), db: Session = Depends(get_db)):
    current_user = _resolve_user(request, token, db)
    att = db.query(MessageAttachment).filter(MessageAttachment.id == attachment_id).first()
    if not att: raise HTTPException(404, "Attachment not found")
    if att.message_id:
        parent = db.query(Message).filter(Message.id == att.message_id).first()
        if parent and parent.is_deleted: raise HTTPException(404, "File not found")
    # authorization: uploader, or member of attached message's conversation
    allowed = att.uploaded_by == current_user.id
    if not allowed and att.message_id:
        msg = db.query(Message).filter(Message.id == att.message_id).first()
        if msg and _is_member(db, msg.conversation_id, current_user.id): allowed = True
    if not allowed: raise HTTPException(403, "Not allowed to access this attachment")
    if not att.file_path: raise HTTPException(404, "File not found")
    # Stream from permanent storage (cloud bucket in production, local disk
    # in dev) with Range passthrough so audio/video seeking works either way.
    _ext_media = {".webm": "audio/webm", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".mov": "video/quicktime", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".pdf": "application/pdf"}
    _ext = ("." + att.file_name.rsplit(".", 1)[-1].lower()) if "." in (att.file_name or "") else ""
    _media = att.file_type if (att.file_type and att.file_type != "application/octet-stream") else _ext_media.get(_ext, att.file_type or "application/octet-stream")
    inline = _media.startswith(("image/", "video/", "audio/"))
    resp = serve_stored(att.file_path, media_type=_media, filename=att.file_name, inline=inline,
                        range_header=request.headers.get("range"))
    if resp is None:
        raise HTTPException(404, "File not found")
    return resp

@router.post("/conversations/{conversation_id}/messages", response_model=MessageOut)
async def send_message(conversation_id: str, payload: MessageCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    if not _is_member(db, conversation_id, current_user.id): raise HTTPException(403, "Not a conversation member")
    content = (payload.content or "").strip()
    attachment_ids = payload.attachment_ids or []
    if not content and not attachment_ids: raise HTTPException(400, "Message content or attachment is required")
    attachments = []
    if attachment_ids:
        attachments = db.query(MessageAttachment).filter(MessageAttachment.id.in_(attachment_ids), MessageAttachment.uploaded_by == current_user.id, MessageAttachment.message_id == None).all()  # noqa: E711
        if len(attachments) != len(set(attachment_ids)): raise HTTPException(400, "One or more attachments are invalid")
    msg_type = payload.message_type or "text"
    if attachments and msg_type in ("text", "file"):
        ct = (attachments[0].file_type or "").lower(); name = (attachments[0].file_name or "").lower()
        if ct.startswith("image/"): msg_type = "image"
        elif ct.startswith("video/"): msg_type = "video"
        elif ct.startswith("audio/") or name.endswith(('.webm','.ogg','.mp3','.wav','.m4a','.aac')): msg_type = "audio"
        else: msg_type = "document"
    msg = Message(conversation_id=conversation_id, sender_id=current_user.id, content=content or (f"Sent a {msg_type}" if attachments else ""), message_type=msg_type, reply_to_id=payload.reply_to_id)
    db.add(msg); db.flush()
    for att in attachments: att.message_id = msg.id
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    notifs = []
    if conv:
        conv.updated_at = datetime.now(timezone.utc)
        for m in conv.members:
            if m.user_id != current_user.id:
                preview = content[:80] if content else f"Sent a {msg_type}"
                n = create_notification(db, user_id=m.user_id, type="message", title=f"New message in {conv.title or current_user.full_name}",
                    message=f"{current_user.full_name}: {preview}", link=f"/dashboard/messages?c={conversation_id}", actor_id=current_user.id,
                    conversation_id=conversation_id, source_message_id=msg.id)
                notifs.append((m.user_id, n))
    db.commit(); db.refresh(msg)
    msg = db.query(Message).filter(Message.id == msg.id).first()
    out = _msg_out(db, msg)
    if conv:
        sender_info = {"id": current_user.id, "full_name": current_user.full_name, "avatar_url": avatar_url_for(current_user)}
        for m in conv.members:
            unread_for_member = _unread_count(db, conversation_id, m.user_id)
            summary_for_member = _unread_summary(db, m.user_id)
            ws_payload = {
                "type": "message", "conversation_id": conversation_id,
                "message": out.model_dump(mode='json'),
                "sender": sender_info,
                "unread_count": unread_for_member,
                "total_unread": summary_for_member["total_unread"],
            }
            await chat_manager.send_to_user(m.user_id, ws_payload)
            # Unread-count event on both sockets so nav badges + popups update
            # even when the user is not on the messages page. Recipients only:
            # the sender's own counts did not change (still sent, harmless).
            unread_payload = {
                "type": "unread_counts", "conversation_id": conversation_id,
                "unread_count": unread_for_member, "total_unread": summary_for_member["total_unread"],
                "conversations": [{"conversation_id": r["conversation_id"], "unread_count": r["unread_count"]} for r in summary_for_member["conversations"]],
                "sender": sender_info,
            }
            await notification_manager.send_to_user(m.user_id, unread_payload)
        for uid, n in notifs:
            await push_notification(uid, type="message", title=n.title, message=n.message, link=n.link, actor_id=current_user.id, notif_id=n.id, created_at=n.created_at,
                                    conversation_id=conversation_id, source_message_id=msg.id,
                                    actor_name=current_user.full_name, actor_avatar_url=avatar_url_for(current_user))
    return out

def _require_own_message(db, message_id, current_user, action: str) -> Message:
    """Backend ownership + membership enforcement for edit/delete (never trust the frontend)."""
    m = db.query(Message).filter(Message.id == message_id).first()
    if not m: raise HTTPException(404, "Message not found")
    if not _is_member(db, m.conversation_id, current_user.id):
        raise HTTPException(403, "Not a conversation member")
    if m.sender_id != current_user.id:
        raise HTTPException(403, f"You can only {action} your own messages")
    return m


@router.patch("/messages/{message_id}", response_model=MessageOut)
async def edit_message(message_id: str, payload: MessageEdit, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    m = _require_own_message(db, message_id, current_user, "edit")
    if m.is_deleted: raise HTTPException(400, "Cannot edit a deleted message")
    content = (payload.content or "").strip()
    if not content: raise HTTPException(400, "Content is required")
    conv = db.query(Conversation).filter(Conversation.id == m.conversation_id).first()
    member_ids = [mem.user_id for mem in conv.members] if conv else []
    created_at = m.created_at  # preserved; only content/updated_at change
    m.content = content; m.is_edited = True
    m.updated_at = datetime.now(timezone.utc)
    db.commit(); db.refresh(m)
    assert m.created_at == created_at
    out = _msg_out(db, m)
    if member_ids:
        await chat_manager.broadcast(member_ids, {"type": "message_edited", "conversation_id": m.conversation_id, "message": out.model_dump(mode='json')})
    return out

@router.delete("/messages/{message_id}")
async def delete_message(message_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    m = _require_own_message(db, message_id, current_user, "delete")
    if m.is_deleted:
        return {"message": "Message deleted", "id": m.id}
    conv = db.query(Conversation).filter(Conversation.id == m.conversation_id).first()
    member_ids = [mem.user_id for mem in conv.members] if conv else []
    # Soft-delete (existing architecture): scrub the body so the original
    # content/attachments can never be retrieved via conversation APIs.
    m.is_deleted = True; m.content = "This message was deleted"; m.is_edited = False; m.is_pinned = False
    m.updated_at = datetime.now(timezone.utc)
    db.commit(); db.refresh(m)
    out = _msg_out(db, m)
    if member_ids:
        await chat_manager.broadcast(member_ids, {"type": "message_deleted", "conversation_id": m.conversation_id, "message_id": m.id, "message": out.model_dump(mode='json')})
    return {"message": "Message deleted", "id": m.id}

@router.post("/messages/{message_id}/pin", response_model=MessageOut)
def pin_message(message_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    m = db.query(Message).filter(Message.id == message_id).first()
    if not m: raise HTTPException(404, "Message not found")
    if not _is_member(db, m.conversation_id, current_user.id): raise HTTPException(403, "Not a conversation member")
    if m.is_deleted: raise HTTPException(400, "Cannot pin a deleted message")
    m.is_pinned = not m.is_pinned
    db.commit(); db.refresh(m)
    return _msg_out(db, m)

@router.post("/messages/{message_id}/reactions", response_model=MessageOut)
def toggle_reaction(message_id: str, payload: ReactionRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    m = db.query(Message).filter(Message.id == message_id).first()
    if not m: raise HTTPException(404, "Message not found")
    if not _is_member(db, m.conversation_id, current_user.id): raise HTTPException(403, "Not a conversation member")
    if m.is_deleted: raise HTTPException(400, "Cannot react to a deleted message")
    emoji = (payload.emoji or "").strip()
    if not emoji: raise HTTPException(400, "Emoji is required")
    existing = db.query(MessageReaction).filter(MessageReaction.message_id == m.id, MessageReaction.user_id == current_user.id, MessageReaction.emoji == emoji).first()
    if existing: db.delete(existing)
    else: db.add(MessageReaction(message_id=m.id, user_id=current_user.id, emoji=emoji))
    db.commit(); db.refresh(m)
    return _msg_out(db, m)

@router.post("/messages/{message_id}/forward", response_model=MessageOut)
async def forward_message(message_id: str, payload: ForwardRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    src = db.query(Message).filter(Message.id == message_id).first()
    if not src or src.is_deleted: raise HTTPException(404, "Message not found")
    if not _is_member(db, src.conversation_id, current_user.id) or not _is_member(db, payload.conversation_id, current_user.id):
        raise HTTPException(403, "Not a member of both conversations")
    msg = Message(conversation_id=payload.conversation_id, sender_id=current_user.id, content=src.content, message_type=src.message_type)
    db.add(msg); db.flush()
    for att in src.attachments:
        db.add(MessageAttachment(message_id=msg.id, uploaded_by=current_user.id, file_name=att.file_name, file_path=att.file_path,
                                 storage_backend=getattr(att, "storage_backend", "local") or "local", storage_key=getattr(att, "storage_key", None),
                                 file_type=att.file_type, file_size=att.file_size))
    # Notify target conversation members like a normal send.
    target = db.query(Conversation).filter(Conversation.id == payload.conversation_id).first()
    notifs = []
    if target:
        for m in target.members:
            if m.user_id != current_user.id:
                preview = (src.content or "")[:80] or f"Sent a {src.message_type}"
                n = create_notification(db, user_id=m.user_id, type="message", title=f"New message in {target.title or current_user.full_name}",
                    message=f"{current_user.full_name}: {preview}", link=f"/dashboard/messages?c={payload.conversation_id}", actor_id=current_user.id,
                    conversation_id=payload.conversation_id, source_message_id=msg.id)
                notifs.append((m.user_id, n))
    db.commit(); db.refresh(msg)
    msg = db.query(Message).filter(Message.id == msg.id).first()
    out = _msg_out(db, msg)
    if target:
        sender_info = {"id": current_user.id, "full_name": current_user.full_name, "avatar_url": avatar_url_for(current_user)}
        await chat_manager.broadcast([m.user_id for m in target.members], {"type": "message", "conversation_id": payload.conversation_id, "message": out.model_dump(mode='json'), "sender": sender_info})
        for uid, n in notifs:
            await push_notification(uid, type="message", title=n.title, message=n.message, link=n.link, actor_id=current_user.id, notif_id=n.id, created_at=n.created_at,
                                    conversation_id=payload.conversation_id, source_message_id=msg.id,
                                    actor_name=current_user.full_name, actor_avatar_url=avatar_url_for(current_user))
            await _push_unread(uid, payload.conversation_id)
    return out

@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str | None = Query(None)):
    # Accept first so auth failures close cleanly (1008) instead of a 403 handshake.
    # Token may be supplied via query param (legacy) or an initial auth message.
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
    chat_manager.active.setdefault(user_id, set()).add(websocket)
    # Sync current unread state immediately on (re)connect.
    await _push_unread(user_id)
    try:
        while True:
            data = await websocket.receive_text()
            try:
                obj = json.loads(data)
                if obj.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
                elif obj.get("type") == "typing":
                    cid = obj.get("conversation_id")
                    is_typing = bool(obj.get("typing", True))
                    if cid:
                        from app.core.database import SessionLocal
                        db = SessionLocal()
                        try:
                            conv = db.query(Conversation).filter(Conversation.id == cid).first()
                            # Only conversation members may signal typing in it.
                            member_ids = [m.user_id for m in conv.members if m.user_id != user_id] if conv and any(m.user_id == user_id for m in conv.members) else []
                        finally:
                            db.close()
                        for uid in member_ids:
                            await chat_manager.send_to_user(uid, {"type": "typing", "conversation_id": cid, "user_id": user_id, "typing": is_typing})
            except Exception:
                pass
    except WebSocketDisconnect:
        chat_manager.disconnect(user_id, websocket)
    except Exception:
        chat_manager.disconnect(user_id, websocket)
