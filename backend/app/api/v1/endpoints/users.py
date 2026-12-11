from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from typing import List, Optional
from app.core.database import get_db
from app.core.deps import get_current_active_user, require_roles
from app.models.user import User, Profile, Role, UserRole, Permission, RolePermission, MemberInvitation
from app.schemas.user import UserOut, ProfileUpdate, UserAdminUpdate, RoleOut, RoleCreate, PermissionOut
from app.services.notify import audit
from app.services.storage import save_upload, delete_local_upload, delete_stored, serve_stored, avatar_url_for, media_type_for, IMAGE_EXTENSIONS, MAX_AVATAR_SIZE
from datetime import datetime, timedelta, timezone
import secrets
import re
from pydantic import BaseModel, Field
from app.core.config import settings
from app.core.security import get_password_hash

router = APIRouter()


def _user_to_out(user: User) -> UserOut:
    return UserOut(
        id=user.id, email=user.email, full_name=user.full_name,
        phone_number=getattr(user, "phone_number", None),
        department=getattr(user, "department", None),
        is_active=user.is_active, is_verified=user.is_verified, is_approved=user.is_approved,
        avatar_url=avatar_url_for(user), roles=user.role_names(), created_at=user.created_at,
        last_login_at=user.last_login_at, profile=user.profile,
    )


def _active_super_admin_count(db: Session, exclude_user_id: Optional[str] = None) -> int:
    q = (
        db.query(func.count(User.id))
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .filter(Role.name == "SUPER_ADMIN", User.is_active == True, User.is_deleted == False)  # noqa: E712
    )
    if exclude_user_id:
        q = q.filter(User.id != exclude_user_id)
    return q.scalar() or 0


def _guard_not_last_active_super_admin(db: Session, target: User) -> None:
    """Block any change that would leave zero active Super Admins."""
    if target.is_deleted or not target.is_active:
        return
    if "SUPER_ADMIN" not in target.role_names():
        return
    if _active_super_admin_count(db, exclude_user_id=target.id) == 0:
        raise HTTPException(
            status_code=400,
            detail="Cannot perform this action: this is the last active Super Admin account.",
        )


def _account_status_filter(status: Optional[str]):
    """Map an admin account-status filter to User column conditions."""
    s = (status or "").strip().lower()
    if s == "active":
        return [User.is_active == True]  # noqa: E712
    if s in ("inactive", "deactivated"):
        return [User.is_active == False]  # noqa: E712
    if s == "pending":
        return [User.is_approved == False]  # noqa: E712
    if s == "approved":
        return [User.is_approved == True]  # noqa: E712
    if s == "verified":
        return [User.is_verified == True]  # noqa: E712
    if s in ("", "all"):
        return []
    raise HTTPException(status_code=400, detail=f"Unknown account status filter: {status}")


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_active_user)):
    return _user_to_out(current_user)


@router.patch("/me", response_model=UserOut)
def update_me(payload: ProfileUpdate, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    if payload.full_name is not None:
        current_user.full_name = payload.full_name
    # avatar_url is managed via dedicated avatar endpoints; ignore direct changes here for safety
    profile = current_user.profile
    if not profile:
        profile = Profile(user_id=current_user.id)
        db.add(profile)
        db.flush()
    for field in ["bio", "headline", "skills", "interests", "location", "website", "github_username", "linkedin_url"]:
        val = getattr(payload, field)
        if val is not None:
            setattr(profile, field, val)
    audit(db, actor_id=current_user.id, action="user.profile_updated", resource_type="user", resource_id=current_user.id)
    db.commit()
    db.refresh(current_user)
    return _user_to_out(current_user)


@router.post("/me/avatar", response_model=UserOut)
def upload_my_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    old_path = current_user.avatar_url
    meta = save_upload(file, folder=f"avatars/{current_user.id}", allowed_extensions=IMAGE_EXTENSIONS, max_size=MAX_AVATAR_SIZE)
    current_user.avatar_url = meta["file_path"]
    audit(db, actor_id=current_user.id, action="user.avatar_updated", resource_type="user", resource_id=current_user.id,
          details=f"avatar={meta['file_path']}")
    db.commit()
    # Delete old file after commit; ignore cleanup errors
    if old_path and old_path != meta["file_path"]:
        delete_stored(old_path)
    db.refresh(current_user)
    return _user_to_out(current_user)


@router.get("/{user_id}/avatar")
@router.get("/{user_id}/avatar{file_ext}")
def get_user_avatar(user_id: str, db: Session = Depends(get_db), file_ext: str = ""):
    """Stream a member's avatar from permanent storage (local dev or cloud).

    Public like the former /uploads static mount (avatars are shown to all
    members); the bytes always come from the stored reference, so cloud
    avatars survive redeploys and browser restarts.
    """
    user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()  # noqa: E712
    if not user or not user.avatar_url:
        raise HTTPException(status_code=404, detail="Avatar not found")
    resp = serve_stored(
        user.avatar_url,
        media_type=media_type_for(user.avatar_url),
        filename=f"avatar{file_ext or ''}",
        inline=True,
        extra_headers={"Cache-Control": "public, max-age=3600"},
    )
    if resp is None:
        raise HTTPException(status_code=404, detail="Avatar not found")
    return resp


@router.delete("/me/avatar", response_model=UserOut)
def delete_my_avatar(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    old_path = current_user.avatar_url
    current_user.avatar_url = None
    audit(db, actor_id=current_user.id, action="user.avatar_deleted", resource_type="user", resource_id=current_user.id)
    db.commit()
    if old_path:
        delete_stored(old_path)
    db.refresh(current_user)
    return _user_to_out(current_user)


@router.get("/", response_model=List[UserOut])
def list_users(
    q: Optional[str] = None,
    role: Optional[str] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    query = db.query(User).filter(User.is_deleted == False)  # noqa: E712
    is_admin = any(r in current_user.role_names() for r in ("SUPER_ADMIN", "ADMIN"))
    # non-admins only see approved active members
    if not is_admin:
        query = query.filter(User.is_active == True, User.is_approved == True)  # noqa: E712
    if q:
        like = f"%{q}%"
        query = query.filter(or_(
            User.full_name.ilike(like),
            User.email.ilike(like),
            User.phone_number.ilike(like),
        ))
    if role:
        query = (
            query.join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .filter(Role.name == role.upper())
        )
    if status and is_admin:
        for cond in _account_status_filter(status):
            query = query.filter(cond)
    users = query.order_by(User.created_at.desc()).limit(200).all()
    return [_user_to_out(u) for u in users]


@router.get("/admin")
def admin_list_users(
    q: Optional[str] = None,
    role: Optional[str] = None,
    status: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN")),
):
    """Paginated admin user listing: search (name/email/phone) + role/status filters.

    status=deleted lists soft-deleted accounts (recoverable via restore).
    """
    deleted_only = (status or "").strip().lower() == "deleted"
    query = db.query(User).filter(User.is_deleted == deleted_only)  # noqa: E712
    if q:
        like = f"%{q}%"
        query = query.filter(or_(
            User.full_name.ilike(like),
            User.email.ilike(like),
            User.phone_number.ilike(like),
        ))
    if role:
        query = (
            query.join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .filter(Role.name == role.upper())
        )
    if not deleted_only:
        for cond in _account_status_filter(status):
            query = query.filter(cond)
    total = query.with_entities(func.count(User.id)).scalar() or 0
    users = (
        query.order_by(User.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return {
        "items": [_user_to_out(u).model_dump(mode="json") for u in users],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


# Roles & permissions (admin) - must be declared before /{user_id}
@router.get("/roles/all", response_model=List[RoleOut])
def list_roles(db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    roles = db.query(Role).order_by(Role.name).all()
    out = []
    for r in roles:
        out.append(RoleOut(id=r.id, name=r.name, description=r.description, is_system=r.is_system,
                           permissions=[rp.permission.code for rp in r.role_permissions if rp.permission]))
    return out


@router.post("/roles", response_model=RoleOut)
def create_role(payload: RoleCreate, db: Session = Depends(get_db), current_user: User = Depends(require_roles("SUPER_ADMIN"))):
    name = payload.name.upper().strip().replace(" ", "_")
    if db.query(Role).filter(Role.name == name).first():
        raise HTTPException(status_code=400, detail="Role already exists")
    role = Role(name=name, description=payload.description, is_system=False)
    db.add(role)
    db.flush()
    for code in payload.permissions:
        perm = db.query(Permission).filter(Permission.code == code).first()
        if perm:
            db.add(RolePermission(role_id=role.id, permission_id=perm.id))
    db.commit()
    db.refresh(role)
    return RoleOut(id=role.id, name=role.name, description=role.description, is_system=role.is_system,
                   permissions=[rp.permission.code for rp in role.role_permissions if rp.permission])


@router.get("/permissions/all", response_model=List[PermissionOut])
def list_permissions(db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    perms = db.query(Permission).order_by(Permission.code).all()
    return [PermissionOut(id=p.id, code=p.code, description=p.description) for p in perms]



class InviteMemberRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=255)
    email: str = Field(min_length=3, max_length=255)
    phone_number: Optional[str] = None
    department: Optional[str] = None
    role: str = "MEMBER"


def _normalize_email(email: str) -> str:
    return email.lower().strip()


def _normalize_phone(phone: Optional[str]) -> Optional[str]:
    if not phone:
        return None
    p = phone.strip().replace(" ", "").replace("-", "")
    if p.startswith("0") and len(p) == 10:
        # Tanzania local format 0XXXXXXXXX -> +255XXXXXXXXX
        p = "+255" + p[1:]
    if p.startswith("255") and len(p) == 12:
        p = "+" + p
    if not re.match(r"^\+[1-9]\d{7,14}$", p):
        raise HTTPException(status_code=400, detail="Invalid phone number format. Use international format like +255712345678.")
    return p


def _invite_out(inv: MemberInvitation, include_link: bool = False):
    now = datetime.now(timezone.utc)
    status = inv.status
    if status == "pending" and inv.expires_at and inv.expires_at.replace(tzinfo=timezone.utc) < now:
        status = "expired"
    out = {
        "id": inv.id,
        "full_name": inv.full_name,
        "email": inv.email,
        "phone_number": inv.phone_number,
        "department": inv.department,
        "role_name": inv.role_name,
        "status": status,
        "expires_at": inv.expires_at,
        "created_at": inv.created_at,
        "accepted_at": inv.accepted_at,
    }
    if include_link:
        frontend_url = (settings.FRONTEND_URL or "http://localhost:3000").rstrip("/")
        out["invite_link"] = f"{frontend_url}/accept-invitation?token={inv.token}"
    return out


@router.post("/invitations")
def create_member_invitation(payload: InviteMemberRequest, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    email = _normalize_email(payload.email)
    phone = _normalize_phone(payload.phone_number)
    role_name = payload.role.upper().strip()
    role = db.query(Role).filter(Role.name == role_name).first()
    if not role:
        raise HTTPException(status_code=400, detail="Invalid role")

    existing = db.query(User).filter(User.email == email, User.is_deleted == False).first()  # noqa: E712
    if existing:
        # Reject duplicates for activated accounts and for emails with a pending invitation.
        # Allow re-inviting an unactivated placeholder whose invitation was revoked/expired.
        pending_inv = db.query(MemberInvitation).filter(MemberInvitation.email == email, MemberInvitation.status == "pending").first()
        if existing.is_approved or pending_inv:
            raise HTTPException(status_code=400, detail="A user with this email already exists")
    if phone:
        existing_phone = db.query(User).filter(User.phone_number == phone, User.is_deleted == False).first()  # noqa: E712
        if existing_phone and (not existing or existing_phone.id != existing.id):
            raise HTTPException(status_code=400, detail="A user with this phone number already exists")

    # cancel previous pending invitations for same email
    old = db.query(MemberInvitation).filter(MemberInvitation.email == email, MemberInvitation.status == "pending").all()
    for o in old:
        o.status = "cancelled"
        o.revoked_at = datetime.now(timezone.utc)

    token = secrets.token_urlsafe(32)
    inv = MemberInvitation(
        full_name=payload.full_name.strip(),
        email=email,
        phone_number=phone,
        department=(payload.department.strip() if payload.department else None),
        role_name=role_name,
        token=token,
        status="pending",
        expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        invited_by=current_user.id,
    )
    db.add(inv)

    # Create or reuse placeholder account (no known password) so admin can see member record
    temp_password = secrets.token_urlsafe(24)
    user = existing
    if user:
        user.full_name = payload.full_name.strip()
        user.phone_number = phone
        user.department = (payload.department.strip() if payload.department else None)
        user.hashed_password = get_password_hash(temp_password)
        user.is_active = True
        user.is_verified = False
        user.is_approved = False
        # ensure role
        db.query(UserRole).filter(UserRole.user_id == user.id).delete()
        db.add(UserRole(user_id=user.id, role_id=role.id))
        if not user.profile:
            db.add(Profile(user_id=user.id))
    else:
        user = User(
            email=email,
            full_name=payload.full_name.strip(),
            phone_number=phone,
            department=(payload.department.strip() if payload.department else None),
            hashed_password=get_password_hash(temp_password),
            is_active=True,
            is_verified=False,
            is_approved=False,  # becomes approved on acceptance
        )
        db.add(user)
        db.flush()
        db.add(Profile(user_id=user.id))
        db.add(UserRole(user_id=user.id, role_id=role.id))

    frontend_url = (settings.FRONTEND_URL or "http://localhost:3000").rstrip("/")
    invite_link = f"{frontend_url}/accept-invitation?token={token}"
    print(f"[DEV] Member invitation link for {email}: {invite_link}")
    audit(db, actor_id=current_user.id, action="member.invited", resource_type="member_invitation", resource_id=inv.id, details=f"email={email}")
    db.commit()
    db.refresh(inv)
    out = _invite_out(inv, include_link=True)
    out["email_delivery"] = "not_configured"
    out["message"] = "Invitation created. Email delivery is not configured; copy and share the invitation link securely."
    return out


@router.get("/invitations")
def list_member_invitations(db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    invs = db.query(MemberInvitation).order_by(MemberInvitation.created_at.desc()).limit(200).all()
    return [_invite_out(i) for i in invs]


@router.post("/invitations/{invitation_id}/resend")
def resend_member_invitation(invitation_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    inv = db.query(MemberInvitation).filter(MemberInvitation.id == invitation_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if inv.status == "accepted":
        raise HTTPException(status_code=400, detail="Invitation already accepted")
    inv.token = secrets.token_urlsafe(32)
    inv.status = "pending"
    inv.expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    inv.revoked_at = None
    frontend_url = (settings.FRONTEND_URL or "http://localhost:3000").rstrip("/")
    invite_link = f"{frontend_url}/accept-invitation?token={inv.token}"
    print(f"[DEV] Resent invitation link for {inv.email}: {invite_link}")
    audit(db, actor_id=current_user.id, action="member.invitation_resent", resource_type="member_invitation", resource_id=inv.id)
    db.commit()
    db.refresh(inv)
    out = _invite_out(inv, include_link=True)
    out["email_delivery"] = "not_configured"
    out["message"] = "Invitation resent. Email delivery is not configured; copy and share the invitation link securely."
    return out


@router.post("/invitations/{invitation_id}/revoke")
def revoke_member_invitation(invitation_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    inv = db.query(MemberInvitation).filter(MemberInvitation.id == invitation_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if inv.status == "accepted":
        raise HTTPException(status_code=400, detail="Cannot revoke an accepted invitation")
    inv.status = "cancelled"
    inv.revoked_at = datetime.now(timezone.utc)
    audit(db, actor_id=current_user.id, action="member.invitation_revoked", resource_type="member_invitation", resource_id=inv.id)
    db.commit()
    return {"message": "Invitation revoked"}

@router.delete("/{user_id}/avatar", response_model=UserOut)
def admin_delete_user_avatar(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN")),
):
    user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    old_path = user.avatar_url
    user.avatar_url = None
    audit(db, actor_id=current_user.id, action="user.avatar_moderated_delete", resource_type="user", resource_id=user.id,
          details=f"removed_avatar={old_path}")
    db.commit()
    if old_path:
        delete_stored(old_path)
    db.refresh(user)
    return _user_to_out(user)


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    # hide unapproved users from non-admins unless self
    if (not user.is_approved or not user.is_active) and current_user.id != user.id:
        if not any(r in current_user.role_names() for r in ["SUPER_ADMIN", "ADMIN"]):
            raise HTTPException(status_code=404, detail="User not found")
    return _user_to_out(user)


@router.patch("/{user_id}", response_model=UserOut)
def admin_update_user(
    user_id: str,
    payload: UserAdminUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN")),
):
    user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    updates = payload.model_dump(exclude_none=True)

    # Validate email/phone before mutating anything (single transaction below).
    new_email = None
    if payload.email is not None:
        new_email = _normalize_email(payload.email)
        if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", new_email):
            raise HTTPException(status_code=400, detail="Invalid email address")
        clash = (
            db.query(User)
            .filter(func.lower(User.email) == new_email, User.id != user.id, User.is_deleted == False)  # noqa: E712
            .first()
        )
        if clash:
            raise HTTPException(status_code=400, detail="A user with this email already exists")
    new_phone = None
    if payload.phone_number is not None:
        new_phone = _normalize_phone(payload.phone_number) if payload.phone_number.strip() else None
        if new_phone:
            clash = db.query(User).filter(User.phone_number == new_phone, User.id != user.id, User.is_deleted == False).first()  # noqa: E712
            if clash:
                raise HTTPException(status_code=400, detail="A user with this phone number already exists")

    # Role validation (all roles must exist before replacing any).
    new_roles = None
    if payload.roles is not None:
        new_roles = [r.upper().strip() for r in payload.roles]
        for role_name in new_roles:
            if not db.query(Role).filter(Role.name == role_name).first():
                raise HTTPException(status_code=400, detail=f"Unknown role: {role_name}")

    # Safety guards: never deactivate yourself, never strand the system
    # without an active Super Admin (deactivation or SUPER_ADMIN removal).
    if payload.is_active is False and user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own account.")
    if payload.is_active is False or (new_roles is not None and "SUPER_ADMIN" not in new_roles):
        _guard_not_last_active_super_admin(db, user)

    if payload.full_name is not None:
        name = payload.full_name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Full name must not be empty")
        user.full_name = name
    if new_email is not None:
        user.email = new_email
    if payload.phone_number is not None:
        user.phone_number = new_phone
    if payload.department is not None:
        user.department = payload.department.strip() or None
    for field in ["is_active", "is_approved", "is_verified"]:
        val = getattr(payload, field)
        if val is not None:
            setattr(user, field, val)
    if new_roles is not None:
        db.query(UserRole).filter(UserRole.user_id == user.id).delete()
        db.flush()
        for role_name in new_roles:
            role = db.query(Role).filter(Role.name == role_name).first()
            db.add(UserRole(user_id=user.id, role_id=role.id))
    audit(db, actor_id=current_user.id, action="user.admin_updated", resource_type="user", resource_id=user.id, details=str(updates))
    db.commit()
    db.refresh(user)
    return _user_to_out(user)


def _user_activity_counts(db: Session, user: User) -> dict:
    from app.models.learning import Submission, SubmissionFile, SubmissionReview
    from app.models.community import Question
    from app.models.attendance import AttendanceRecord
    from app.models.notification import AuditLog, Notification

    return {
        "submissions": db.query(func.count(Submission.id)).filter(Submission.user_id == user.id).scalar() or 0,
        "submitted_submissions": db.query(func.count(Submission.id)).filter(
            Submission.user_id == user.id, Submission.status != "draft"
        ).scalar() or 0,
        "submission_files": db.query(func.count(SubmissionFile.id)).filter(SubmissionFile.uploaded_by == user.id).scalar() or 0,
        "reviews_given": db.query(func.count(SubmissionReview.id)).filter(SubmissionReview.reviewer_id == user.id).scalar() or 0,
        "questions": db.query(func.count(Question.id)).filter(Question.author_id == user.id).scalar() or 0,
        "attendance_records": db.query(func.count(AttendanceRecord.id)).filter(AttendanceRecord.user_id == user.id).scalar() or 0,
        "notifications": db.query(func.count(Notification.id)).filter(Notification.user_id == user.id).scalar() or 0,
        "admin_actions": db.query(func.count(AuditLog.id)).filter(AuditLog.actor_id == user.id).scalar() or 0,
    }


@router.get("/{user_id}/activity")
def get_user_activity(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN")),
):
    """Admin profile/activity view: account facts + preserved-record counts."""
    from app.models.notification import AuditLog

    user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    recent = (
        db.query(AuditLog)
        .filter(AuditLog.actor_id == user.id)
        .order_by(AuditLog.created_at.desc())
        .limit(10)
        .all()
    )
    return {
        "user": _user_to_out(user).model_dump(mode="json"),
        "counts": _user_activity_counts(db, user),
        "recent_admin_actions": [
            {"id": l.id, "action": l.action, "resource_type": l.resource_type,
             "resource_id": l.resource_id, "created_at": l.created_at}
            for l in recent
        ],
    }


@router.delete("/{user_id}")
def admin_delete_user(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("SUPER_ADMIN")),
):
    """Soft-delete a user (Super Admins only).

    The row and every related record (submissions, files, reviews/grades,
    attendance, questions) are preserved — only `is_deleted`/`is_active`
    change, because hard deletion would cascade-destroy shared records
    (`Submission.user_id` is ON DELETE CASCADE) or fail on restricted FKs.
    The account can be brought back with POST /{user_id}/restore.
    """
    user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    _guard_not_last_active_super_admin(db, user)
    counts = _user_activity_counts(db, user)
    user.is_deleted = True
    user.is_active = False
    audit(db, actor_id=current_user.id, action="user.deleted", resource_type="user", resource_id=user.id,
          details=f"soft_delete; preserved_counts={counts}")
    db.commit()
    return {
        "message": "User deleted. Their submissions, grades and other records were preserved.",
        "preserved_counts": counts,
    }


@router.post("/{user_id}/restore", response_model=UserOut)
def admin_restore_user(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("SUPER_ADMIN")),
):
    user = db.query(User).filter(User.id == user_id, User.is_deleted == True).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="Deleted user not found")
    user.is_deleted = False
    user.is_active = True
    audit(db, actor_id=current_user.id, action="user.restored", resource_type="user", resource_id=user.id)
    db.commit()
    db.refresh(user)
    return _user_to_out(user)
