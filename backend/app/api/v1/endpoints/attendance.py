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


def _session_out(s: AttendanceSession) -> SessionOut:
    return SessionOut.model_validate(s)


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
    s = AttendanceSession(
        **payload.model_dump(),
        created_by=current_user.id,
    )
    _ensure_qr_token(s, regenerate=True)
    db.add(s)
    audit(db, actor_id=current_user.id, action="session.created", resource_type="session", resource_id=s.id)
    db.commit()
    db.refresh(s)
    return _session_out(s)


@router.get("/sessions", response_model=List[SessionOut])
def list_sessions(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    sessions = db.query(AttendanceSession).filter(AttendanceSession.is_deleted == False).order_by(AttendanceSession.start_time.desc()).all()  # noqa: E712
    return [_session_out(s) for s in sessions]


@router.get("/sessions/{session_id}", response_model=SessionOut)
def get_session(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    return _session_out(s)


@router.patch("/sessions/{session_id}", response_model=SessionOut)
def update_session(session_id: str, payload: SessionCreate, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    for k, v in payload.model_dump().items():
        setattr(s, k, v)
    audit(db, actor_id=current_user.id, action="session.updated", resource_type="session", resource_id=s.id)
    db.commit()
    db.refresh(s)
    return _session_out(s)


@router.post("/sessions/{session_id}/open", response_model=SessionOut)
def open_session(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    s.is_open = True
    _ensure_qr_token(s)
    audit(db, actor_id=current_user.id, action="session.opened", resource_type="session", resource_id=s.id)
    db.commit()
    db.refresh(s)
    return _session_out(s)


@router.post("/sessions/{session_id}/close", response_model=SessionOut)
def close_session(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    s.is_open = False
    audit(db, actor_id=current_user.id, action="session.closed", resource_type="session", resource_id=s.id)
    db.commit()
    db.refresh(s)
    return _session_out(s)


@router.post("/sessions/{session_id}/qr/regenerate", response_model=SessionOut)
def regenerate_qr(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    _ensure_qr_token(s, regenerate=True)
    audit(db, actor_id=current_user.id, action="session.qr_regenerated", resource_type="session", resource_id=s.id)
    db.commit(); db.refresh(s)
    return _session_out(s)


@router.post("/sessions/{session_id}/qr/disable", response_model=SessionOut)
def disable_qr(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id, AttendanceSession.is_deleted == False).first()  # noqa: E712
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    s.qr_token = None
    s.qr_expires_at = None
    audit(db, actor_id=current_user.id, action="session.qr_disabled", resource_type="session", resource_id=s.id)
    db.commit(); db.refresh(s)
    return _session_out(s)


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
    return {"session": _session_out(s), "valid": True}


@router.post("/sessions/{session_id}/check-in", response_model=AttendanceOut)
def check_in(session_id: str, payload: CheckInRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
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

    # QR verification
    if payload.qr_token:
        if not s.qr_token or s.qr_token != payload.qr_token:
            raise HTTPException(status_code=400, detail="Invalid or expired QR code")
        if s.qr_expires_at and _normalize_dt(s.qr_expires_at) < now:
            raise HTTPException(status_code=400, detail="This QR code has expired")
        method = "qr"

    # Code verification (authorized alternative/manual code)
    if payload.attendance_code:
        if not s.attendance_code or payload.attendance_code.strip().lower() != s.attendance_code.strip().lower():
            raise HTTPException(status_code=400, detail="Invalid attendance code")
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

    # Late detection (more than 10 minutes after start)
    if now > start + timedelta(minutes=10):
        status_val = "late"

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
        })
    # dashboard summary
    total_members = db.query(User).filter(User.is_deleted == False, User.is_approved == True).count()  # noqa: E712
    present = sum(1 for r in recs if r.status == "present")
    late = sum(1 for r in recs if r.status == "late")
    absent = max(0, total_members - len(recs))
    return {"session": _session_out(s), "summary": {"total_registered_members": total_members, "present": present, "late": late, "absent": absent, "checked_in": len(recs)}, "records": out}


@router.get("/my", response_model=List[AttendanceOut])
def my_attendance(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    recs = db.query(AttendanceRecord).filter(AttendanceRecord.user_id == current_user.id).order_by(AttendanceRecord.created_at.desc()).all()
    return [AttendanceOut.model_validate(r) for r in recs]


@router.post("/sessions/{session_id}/manual")
def manual_attendance(session_id: str, user_id: str, status_val: str = "present", db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    rec = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == session_id, AttendanceRecord.user_id == user_id).first()
    if rec:
        before = rec.status
        rec.status = status_val
        rec.verified_by = current_user.id
        rec.notes = (rec.notes or "") + f" [Manual correction by admin: {before}->{status_val}]"
    else:
        rec = AttendanceRecord(session_id=session_id, user_id=user_id, status=status_val, check_in_method="manual",
                               check_in_time=datetime.now(timezone.utc), verified_by=current_user.id,
                               notes=f"Manual record by admin: {status_val}")
        db.add(rec)
    audit(db, actor_id=current_user.id, action="attendance.manual_update", resource_type="attendance", resource_id=rec.id,
          details=f"user={user_id},status={status_val}")
    db.commit()
    return {"message": "Attendance updated"}


@router.get("/sessions/{session_id}/export")
def export_attendance(session_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    s = db.query(AttendanceSession).filter(AttendanceSession.id == session_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    recs = db.query(AttendanceRecord).filter(AttendanceRecord.session_id == session_id).all()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["User Name", "Email", "Status", "Method", "Check-in Time", "Distance (m)", "Notes"])
    for r in recs:
        u = db.query(User).filter(User.id == r.user_id).first()
        writer.writerow([u.full_name if u else r.user_id, u.email if u else "", r.status, r.check_in_method, r.check_in_time, r.distance_meters, r.notes or ""])
    output.seek(0)
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f"attachment; filename=attendance-{session_id}.csv"})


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
