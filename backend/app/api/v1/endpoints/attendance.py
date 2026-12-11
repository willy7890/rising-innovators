from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from typing import List, Optional
from datetime import datetime, timezone, timedelta
import math, io, csv, secrets

from app.core.database import get_db
from app.core.deps import get_current_active_user, require_roles
from app.core.security import create_token, decode_token
from app.models.user import User
from app.models.attendance import Session as AttendanceSession, AttendanceRecord
from app.schemas.entities import SessionCreate, SessionOut, CheckInRequest, AttendanceOut
from app.services.notify import audit, create_notification
from app.services.storage import avatar_url_for

router = APIRouter()


def haversine_m(lat1, lon1, lat2, lon2):
    R = 6371000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dl / 2) ** 2
    return 2 * R * math.atan2(math.sqrt(a), math.sqrt(1 - a))


STAFF_ROLES = {"ADMIN", "COORDINATOR", "SUPER_ADMIN"}


def _is_staff(user: Optional[User]) -> bool:
    if user is None:
        return False
    try:
        return bool(set(user.role_names()) & STAFF_ROLES)
    except Exception:
        return False


def _session_out(s: AttendanceSession, viewer: Optional[User] = None) -> SessionOut:
    """Session for API consumers. QR tokens / attendance codes are secrets:
    only staff (or the session creator) ever receive them — a member who
    lists sessions must not be able to harvest another session's code."""
    out = SessionOut.model_validate(s)
    if not _is_staff(viewer) and (viewer is None or viewer.id != s.created_by):
        out.qr_token = None
        out.attendance_code = None
        out.attendance_code_expires_at = None
    return out


def _normalize_mode(value: Optional[str]) -> str:
    mode = (value or "physical").strip().lower()
    if mode not in ("online", "physical"):
        raise HTTPException(status_code=400, detail="attendance_mode must be 'online' or 'physical'")
    return mode


def _is_online(s: AttendanceSession) -> bool:
    # Legacy rows (pre-migration) have no/unknown mode -> physical (GPS).
    return (getattr(s, "attendance_mode", None) or "").strip().lower() == "online"


def _generate_attendance_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # unambiguous characters
    return "".join(secrets.choice(alphabet) for _ in range(6))


def _ensure_attendance_code(s: AttendanceSession, *, regenerate: bool = False) -> Optional[str]:
    """Ensure an online session has a live attendance code.

    The code expires at the session end (and immediately when the window is
    closed — see close_session). An expired/missing code is (re)generated
    when the session is opened; admin-supplied codes get the same expiry.
    """
    now = datetime.now(timezone.utc)
    end = _normalize_dt(s.end_time)
    expires = getattr(s, "attendance_code_expires_at", None)
    code_live = bool(s.attendance_code) and (expires is None or _normalize_dt(expires) > now)
    if regenerate or not code_live:
        if not s.attendance_code or regenerate or (expires is not None and _normalize_dt(expires) <= now):
            s.attendance_code = _generate_attendance_code()
    s.attendance_code_expires_at = end
    return s.attendance_code


def _validate_qr(s: AttendanceSession, token: str, now: datetime) -> None:
    if not s.qr_token or s.qr_token != token:
        raise HTTPException(status_code=400, detail="Invalid or expired QR code")
    if s.qr_expires_at and _normalize_dt(s.qr_expires_at) < now:
        raise HTTPException(status_code=400, detail="This QR code has expired")


def _validate_code(s: AttendanceSession, code: str, now: datetime) -> None:
    if not s.attendance_code or code.strip().lower() != s.attendance_code.strip().lower():
        raise HTTPException(status_code=400, detail="Invalid attendance code")
    expires = getattr(s, "attendance_code_expires_at", None)
    if expires is not None and _normalize_dt(expires) < now:
        raise HTTPException(status_code=400, detail="This attendance code has expired")


def _normalize_dt(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _ensure_qr_token(s: AttendanceSession, *, regenerate: bool = False) -> str:
    now = datetime.now(timezone.utc)
    if (not regenerate) and s.qr_token and s.qr_expires_at and _normalize_dt(s.qr_expires_at) > now:
        return s.qr_token
    # secure, unpredictable token tied to session; stored server-side so it can be invalidated/regenerated
    token = secrets.token_urlsafe(32)
    s.qr_token = token
    # expire at session end or 12h, whichever is sooner but still usable
    end = _normalize_dt(s.end_time)
    s.qr_expires_at = min(end, now + timedelta(hours=12))
    return token


def _validate_gps(lat: Optional[float], lon: Optional[float], accuracy: Optional[float], session: AttendanceSession):
    if lat is None or lon is None:
        return None
    if not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
        raise HTTPException(status_code=400, detail="Invalid GPS coordinates")
    if accuracy is not None:
        if accuracy < 0:
            raise HTTPException(status_code=400, detail="Invalid GPS accuracy value")
        if accuracy > 150:
            raise HTTPException(status_code=400, detail="GPS accuracy is too low. Please move to an open area and try again.")
    if session.latitude is not None and session.longitude is not None:
        distance = haversine_m(lat, lon, session.latitude, session.longitude)
        # allow small accuracy buffer (but never trust client distance)
        allowed = float(session.radius_meters) + min(float(accuracy or 0.0), 50.0)
        if distance > allowed:
            raise HTTPException(status_code=400, detail=f"You are outside the allowed radius ({int(distance)}m away, allowed {session.radius_meters}m)")
        return distance
    return None


@router.post("/sessions", response_model=SessionOut)
def create_session(payload: SessionCreate, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    data = payload.model_dump()
    data["attendance_mode"] = _normalize_mode(data.get("attendance_mode"))
    if data["attendance_mode"] == "online":
        # Online sessions never use GPS: venue coordinates/radius do not apply.
        data["latitude"] = None
        data["longitude"] = None
    s = AttendanceSession(
        **data,
        created_by=current_user.id,
    )
    _ensure_qr_token(s, regenerate=True)
    if _is_online(s):
        _ensure_attendance_code(s)
    elif s.attendance_code:
        s.attendance_code_expires_at = _normalize_dt(s.end_time)
    db.add(s)
    audit(db, actor_id=current_user.id, action="session.created", resource_type="session", resource_id=s.id,
          details=f"attendance_mode={s.attendance_mode}")
    db.commit()
    db.refresh(s)
    return _session_out(s, current_user)


@router.get("/sessions", response_model=List[SessionOut])
def list_sessions(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    sessions = db.query(AttendanceSession).filter(AttendanceSession.is_deleted == False).order_by(AttendanceSession.start_time.desc()).all()  # noqa: E712
    return [_session_out(s, current_user) for s in sessions]


@router.get("/sessions/{session_id}", response_model=SessionOut)
def get_session(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    return _session_out(s, current_user)


@router.patch("/sessions/{session_id}", response_model=SessionOut)
def update_session(session_id: str, payload: SessionCreate, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    data = payload.model_dump()
    data["attendance_mode"] = _normalize_mode(data.get("attendance_mode"))
    if data["attendance_mode"] == "online":
        data["latitude"] = None
        data["longitude"] = None
    for k, v in data.items():
        setattr(s, k, v)
    if _is_online(s):
        _ensure_attendance_code(s)
    elif s.attendance_code:
        s.attendance_code_expires_at = _normalize_dt(s.end_time)
    audit(db, actor_id=current_user.id, action="session.updated", resource_type="session", resource_id=s.id,
          details=f"attendance_mode={s.attendance_mode}")
    db.commit()
    db.refresh(s)
    return _session_out(s, current_user)


@router.post("/sessions/{session_id}/open", response_model=SessionOut)
def open_session(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    s.is_open = True
    _ensure_qr_token(s)
    if _is_online(s):
        # (Re)activate the attendance code for this open window.
        _ensure_attendance_code(s)
    audit(db, actor_id=current_user.id, action="session.opened", resource_type="session", resource_id=s.id)
    db.commit()
    db.refresh(s)
    return _session_out(s, current_user)


@router.post("/sessions/{session_id}/close", response_model=SessionOut)
def close_session(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    s.is_open = False
    # Closing the window expires the attendance code immediately, even if
    # the session is later reopened within its scheduled window — reopening
    # regenerates a fresh code (see _ensure_attendance_code).
    if s.attendance_code:
        s.attendance_code_expires_at = datetime.now(timezone.utc)
    audit(db, actor_id=current_user.id, action="session.closed", resource_type="session", resource_id=s.id)
    db.commit()
    db.refresh(s)
    return _session_out(s, current_user)


@router.post("/sessions/{session_id}/qr/regenerate", response_model=SessionOut)
def regenerate_qr(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    _ensure_qr_token(s, regenerate=True)
    audit(db, actor_id=current_user.id, action="session.qr_regenerated", resource_type="session", resource_id=s.id)
    db.commit(); db.refresh(s)
    return _session_out(s, current_user)


@router.post("/sessions/{session_id}/qr/disable", response_model=SessionOut)
def disable_qr(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    s.qr_token = None
    s.qr_expires_at = None
    audit(db, actor_id=current_user.id, action="session.qr_disabled", resource_type="session", resource_id=s.id)
    db.commit(); db.refresh(s)
    return _session_out(s, current_user)


@router.post("/sessions/{session_id}/code/regenerate", response_model=SessionOut)
def regenerate_attendance_code(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    """Issue a fresh attendance code (the previous code stops working)."""
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    _ensure_attendance_code(s, regenerate=True)
    audit(db, actor_id=current_user.id, action="session.code_regenerated", resource_type="session", resource_id=s.id)
    db.commit(); db.refresh(s)
    return _session_out(s, current_user)


@router.post("/sessions/{session_id}/code/disable", response_model=SessionOut)
def disable_attendance_code(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    """Revoke the attendance code (QR check-in remains available)."""
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    s.attendance_code = None
    s.attendance_code_expires_at = None
    audit(db, actor_id=current_user.id, action="session.code_disabled", resource_type="session", resource_id=s.id)
    db.commit(); db.refresh(s)
    return _session_out(s, current_user)


@router.get("/check-in/resolve")
def resolve_qr_token(token: str = Query(...), db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = db.query(AttendanceSession).filter(AttendanceSession.qr_token == token, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=400, detail="Invalid or expired QR code")
    if s.qr_expires_at and _normalize_dt(s.qr_expires_at) < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="This QR code has expired")
    if not s.is_open:
        # still resolve session so UI can show clear message, but mark invalid for check-in
        raise HTTPException(status_code=400, detail="This session is closed. QR check-in is not available.")
    return {"session": _session_out(s, current_user), "valid": True}


@router.post("/sessions/{session_id}/check-in", response_model=AttendanceOut)
async def check_in(session_id: str, payload: CheckInRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    if not s.is_open:
        raise HTTPException(status_code=400, detail="Attendance is not open for this session")

    now = datetime.now(timezone.utc)
    start = _normalize_dt(s.start_time)
    end = _normalize_dt(s.end_time)
    if now > end:
        raise HTTPException(status_code=400, detail="This session has ended")
    # allow 15 minutes early
    if now < (start - timedelta(minutes=15)):
        raise HTTPException(status_code=400, detail="Check-in is not open yet for this session")

    existing = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == s.id, AttendanceRecord.user_id == current_user.id).first()
    if existing:
        raise HTTPException(status_code=400, detail="You have already checked in for this session.")

    method = "manual"
    distance = None
    status_val = "present"
    online = _is_online(s)

    if online:
        # ---- ONLINE session: QR/code verification only. GPS is never
        # requested, validated or stored, and there is no distance limit —
        # members may join from anywhere. A valid session credential
        # (QR token or attendance code) is mandatory.
        if payload.qr_token:
            _validate_qr(s, payload.qr_token, now)
            method = "qr"
        if payload.attendance_code:
            _validate_code(s, payload.attendance_code, now)
            method = "code"
        if method == "manual":
            raise HTTPException(status_code=400, detail="Online check-in requires the session QR code or attendance code. Location is not required for online sessions.")
        payload.latitude = None
        payload.longitude = None
    else:
        # ---- PHYSICAL session: existing GPS geofence workflow (unchanged).
        # QR verification
        if payload.qr_token:
            _validate_qr(s, payload.qr_token, now)
            method = "qr"

        # Code verification (authorized alternative/manual code)
        if payload.attendance_code:
            _validate_code(s, payload.attendance_code, now)
            method = "code"

        # GPS verification
        has_geo = s.latitude is not None and s.longitude is not None
        if payload.latitude is not None and payload.longitude is not None:
            distance = _validate_gps(payload.latitude, payload.longitude, payload.accuracy, s)
            if method == "manual":
                method = "gps"
        elif has_geo:
            # Venue-configured session: require GPS unless an authorized attendance code fallback is used.
            if method == "code":
                # Authorized fallback when GPS is unavailable/denied; do not falsely claim GPS verification.
                pass
            else:
                raise HTTPException(status_code=400, detail="Location is required for this session. Please allow GPS permission and try again. If GPS is unavailable, ask an admin for the authorized attendance code.")

    # Mark as present if checked in within the allowed window.
    # (Previous behavior marked late after 10 minutes past start; removed to
    # avoid incorrectly flagging everyone as late when sessions run long.)
    status_val = "present"

    record = AttendanceRecord(
        session_id=s.id,
        user_id=current_user.id,
        status=status_val,
        check_in_method=method,
        check_in_time=now,
        check_in_latitude=payload.latitude,
        check_in_longitude=payload.longitude,
        distance_meters=distance,
    )
    db.add(record)
    try:
        audit(db, actor_id=current_user.id, action="attendance.checked_in", resource_type="attendance", resource_id=record.id,
              details=f"session={s.id},method={method},status={status_val},distance={distance}")
        create_notification(db, user_id=current_user.id, type="attendance", title="Attendance confirmed",
                            message=f"Your attendance for '{s.title}' was recorded as {status_val}.",
                            link="/dashboard/attendance")
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="You have already checked in for this session.")
    db.refresh(record)
    # Realtime admin view: push the new check-in to staff on the
    # notifications socket so open admin dashboards update immediately
    # (the admin UI also polls as a fallback).
    try:
        from app.services.realtime import notification_manager

        staff = [u for u in db.query(User).filter(User.is_deleted == False).all() if _is_staff(u)]  # noqa: E712
        payload_event = {
            "type": "attendance_checked_in",
            "session_id": s.id,
            "session_title": s.title,
            "attendance_mode": "online" if online else "physical",
            "user_id": current_user.id,
            "user_name": current_user.full_name,
            "method": method,
            "status": status_val,
            "check_in_time": now.isoformat(),
        }
        for staff_user in staff:
            await notification_manager.send_to_user(staff_user.id, payload_event)
    except Exception:
        pass
    return AttendanceOut.model_validate(record)


@router.get("/sessions/{session_id}/records")
def session_records(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    recs = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == session_id).order_by(AttendanceRecord.check_in_time.desc()).all()
    out = []
    for r in recs:
        u = db.query(User).filter(User.id == r.user_id).first()
        admin_user = db.query(User).filter(User.id == r.verified_by).first() if r.verified_by else None
        out.append({
            "id": r.id,
            "session_id": r.session_id,
            "user_id": r.user_id,
            "user_name": u.full_name if u else "Unknown",
            "user_email": u.email if u else None,
            "avatar_url": avatar_url_for(u) if u else None,
            "status": r.status,
            "check_in_method": r.check_in_method,
            "check_in_time": r.check_in_time,
            "distance_meters": r.distance_meters,
            "notes": r.notes,
            "verified_by_name": admin_user.full_name if admin_user else None,
            "added_by_admin": (r.check_in_method or "").upper() == "ADMIN_MANUAL" or bool(r.verified_by and (r.check_in_method or "").lower() == "manual"),
        })
    # dashboard summary
    total_members = db.query(User).filter(User.is_deleted == False, User.is_approved == True).count()  # noqa: E712
    present = sum(1 for r in recs if r.status == "present")
    late = sum(1 for r in recs if r.status == "late")
    absent = max(0, total_members - len(recs))
    checked_in_ids = {r.user_id for r in recs}
    not_checked_in = [
        {"user_id": u.id, "user_name": u.full_name, "user_email": u.email}
        for u in db.query(User).filter(User.is_deleted == False, User.is_approved == True).all()  # noqa: E712
        if u.id not in checked_in_ids
    ]
    return {"session": _session_out(s, current_user),
            "summary": {"total_registered_members": total_members, "present": present, "late": late, "absent": absent, "checked_in": len(recs)},
            "records": out, "not_checked_in": not_checked_in}


@router.get("/my", response_model=List[AttendanceOut])
def my_attendance(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    recs = db.query(AttendanceRecord).filter(AttendanceRecord.user_id == current_user.id).order_by(AttendanceRecord.created_at.desc()).all()
    return [AttendanceOut.model_validate(r) for r in recs]


@router.post("/sessions/{session_id}/manual")
def manual_attendance(session_id: str, user_id: str, status_val: str = "present", reason: Optional[str] = None, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    """Manual correction/add by admin. New adds use ADMIN_MANUAL method."""
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    rec = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == session_id, AttendanceRecord.user_id == user_id).first()
    if rec:
        before = rec.status
        rec.status = status_val if status_val in ("present", "late", "absent") else rec.status
        rec.verified_by = current_user.id
        note_parts = []
        if before != rec.status:
            note_parts.append(f"status {before}->{rec.status}")
        if reason and reason.strip():
            note_parts.append(f"reason: {reason.strip()}")
        if note_parts:
            rec.notes = (rec.notes or "") + f" [Admin correction: {', '.join(note_parts)}]"
        elif reason and reason.strip():
            rec.notes = (rec.notes or "") + f" [Admin note: {reason.strip()}]"
        audit(db, actor_id=current_user.id, action="attendance.manual_update", resource_type="attendance", resource_id=rec.id,
              details=f"user={user_id},status={rec.status},reason={reason or ''}")
        db.commit()
        return {"message": "Attendance updated", "already_existed": True, "existing": {
            "id": rec.id, "status": rec.status, "check_in_method": rec.check_in_method,
            "check_in_time": rec.check_in_time.isoformat() if rec.check_in_time else None, "notes": rec.notes,
        }}
    else:
        notes = "Added by admin (ADMIN_MANUAL)"
        if reason and reason.strip():
            notes += f": {reason.strip()}"
        rec = AttendanceRecord(session_id=session_id, user_id=user_id, status=status_val if status_val in ("present", "late", "absent") else "present",
                               check_in_method="ADMIN_MANUAL",
                               check_in_time=datetime.now(timezone.utc), verified_by=current_user.id,
                               notes=notes)
        db.add(rec)
        audit(db, actor_id=current_user.id, action="attendance.manual_add", resource_type="attendance", resource_id=rec.id,
              details=f"user={user_id},status={rec.status},reason={reason or ''}")
        db.commit()
        db.refresh(rec)
        return {"message": "Attendance added", "already_existed": False, "record_id": rec.id}


@router.post("/sessions/{session_id}/manual-bulk")
def manual_attendance_bulk(session_id: str, payload: dict, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    """Bulk add/assist: add multiple users as present (ADMIN_MANUAL). Skips those who already have a record."""
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    user_ids = payload.get("user_ids") or []
    if not isinstance(user_ids, list) or len(user_ids) == 0:
        raise HTTPException(status_code=400, detail="user_ids (non-empty list) is required")
    reason = (payload.get("reason") or "").strip() or None
    status_val = payload.get("status") or "present"
    if status_val not in ("present", "late", "absent"):
        status_val = "present"
    added = 0
    skipped = 0
    skipped_details = []
    for uid in user_ids:
        user = db.query(User).filter(User.id == uid).first()
        if not user:
            skipped += 1
            skipped_details.append({"user_id": uid, "reason": "user_not_found"})
            continue
        rec = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == session_id, AttendanceRecord.user_id == uid).first()
        if rec:
            skipped += 1
            skipped_details.append({"user_id": uid, "reason": "already_recorded", "status": rec.status, "method": rec.check_in_method})
            continue
        notes = "Added by admin (ADMIN_MANUAL)"
        if reason:
            notes += f": {reason}"
        rec = AttendanceRecord(session_id=session_id, user_id=uid, status=status_val, check_in_method="ADMIN_MANUAL",
                               check_in_time=datetime.now(timezone.utc), verified_by=current_user.id, notes=notes)
        db.add(rec)
        audit(db, actor_id=current_user.id, action="attendance.manual_add", resource_type="attendance", resource_id=rec.id,
              details=f"user={uid},status={status_val},reason={reason or ''},bulk=true")
        added += 1
    db.commit()
    return {"message": f"Added {added} member(s)", "added": added, "skipped": skipped, "skipped_details": skipped_details}


@router.get("/sessions/{session_id}/export")
def export_attendance(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    recs = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == session_id).all()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["User Name", "Email", "Status", "Method", "Check-in Time", "Distance (m)", "Notes", "Session Mode"])
    for r in recs:
        u = db.query(User).filter(User.id == r.user_id).first()
        writer.writerow([u.full_name if u else r.user_id, u.email if u else "", r.status, r.check_in_method, r.check_in_time, r.distance_meters, r.notes or "", "online" if _is_online(s) else "physical"])
    output.seek(0)
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f"attachment; filename=attendance-{session_id}.csv"})


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    """Permanently delete a session and all its attendance records (cascade). Admin audited."""
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    rec_count = db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.session_id == session_id).scalar() or 0
    title = s.title
    db.delete(s)
    audit(db, actor_id=current_user.id, action="session.deleted", resource_type="session", resource_id=session_id,
          details=f"title={title},attendance_records_deleted={rec_count}")
    db.commit()
    return {"message": "Session deleted", "deleted_attendance_records": rec_count}


@router.post("/sessions/bulk-delete")
def bulk_delete_sessions(payload: dict, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    ids = payload.get("ids") or []
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids (non-empty list) is required")
    deleted = 0
    total_recs = 0
    for sid in ids:
        s = db.query(AttendanceSession).filter(AttendanceSession.id == sid).first()
        if not s:
            continue
        rec_count = db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.session_id == sid).scalar() or 0
        total_recs += rec_count
        db.delete(s)
        audit(db, actor_id=current_user.id, action="session.deleted", resource_type="session", resource_id=sid,
              details=f"title={s.title},attendance_records_deleted={rec_count},bulk=true")
        deleted += 1
    db.commit()
    return {"message": "Sessions deleted", "deleted_sessions": deleted, "deleted_attendance_records": total_recs}


@router.delete("/records/{record_id}")
def delete_attendance_record(record_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    rec = db.query(AttendanceRecord).filter(AttendanceRecord.id == record_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Attendance record not found")
    audit(db, actor_id=current_user.id, action="attendance.record_deleted", resource_type="attendance", resource_id=record_id,
          details=f"session_id={rec.session_id},user_id={rec.user_id},status={rec.status}")
    db.delete(rec)
    db.commit()
    return {"message": "Attendance record deleted"}


@router.post("/records/bulk-delete")
def bulk_delete_attendance_records(payload: dict, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    ids = payload.get("ids") or []
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids (non-empty list) is required")
    deleted = 0
    for rid in ids:
        rec = db.query(AttendanceRecord).filter(AttendanceRecord.id == rid).first()
        if not rec:
            continue
        audit(db, actor_id=current_user.id, action="attendance.record_deleted", resource_type="attendance", resource_id=rid,
              details=f"session_id={rec.session_id},user_id={rec.user_id},status={rec.status},bulk=true")
        db.delete(rec)
        deleted += 1
    db.commit()
    return {"message": "Attendance records deleted", "deleted": deleted}


@router.patch("/records/{record_id}")
def update_attendance_record(record_id: str, payload: dict, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    rec = db.query(AttendanceRecord).filter(AttendanceRecord.id == record_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Attendance record not found")
    new_status = payload.get("status")
    new_notes = payload.get("notes")
    changes = []
    if new_status is not None and new_status in ("present", "late", "absent"):
        if rec.status != new_status:
            changes.append(f"status:{rec.status}->{new_status}")
            rec.status = new_status
    if new_notes is not None:
        rec.notes = str(new_notes)
        changes.append("notes_updated")
    rec.verified_by = current_user.id
    audit(db, actor_id=current_user.id, action="attendance.record_updated", resource_type="attendance", resource_id=record_id,
          details=f"session_id={rec.session_id},user_id={rec.user_id},changes={','.join(changes) if changes else 'none'}")
    db.commit()
    return {"message": "Attendance record updated"}


@router.get("/stats/summary")
def attendance_summary(db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    total_sessions = db.query(func.count(AttendanceSession.id)).filter(AttendanceSession.is_deleted == False).scalar()  # noqa: E712
    total_records = db.query(func.count(AttendanceRecord.id)).scalar()
    present = db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.status == "present").scalar()
    late = db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.status == "late").scalar()
    absent = db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.status == "absent").scalar()
    return {
        "total_sessions": total_sessions,
        "total_records": total_records,
        "present": present,
        "late": late,
        "absent": absent,
    }
