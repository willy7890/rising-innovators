from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from datetime import timedelta
from app.core.database import get_db
from app.core.security import (
    verify_password, get_password_hash, create_access_token, create_refresh_token,
    decode_token, create_token
)
from app.core.config import settings
from app.core.deps import get_current_user
from app.models.user import User, Profile, Role, UserRole, MemberInvitation
from app.models.notification import SystemSetting
from app.schemas.auth import (
    RegisterRequest, LoginRequest, TokenResponse, RefreshRequest,
    ForgotPasswordRequest, ResetPasswordRequest, VerifyEmailRequest, ChangePasswordRequest
)
from pydantic import BaseModel, Field
from datetime import datetime, timezone
from app.schemas.user import UserOut
from app.services.notify import audit
from app.services.storage import avatar_url_for

router = APIRouter()


def _get_setting(db: Session, key: str, default: str = "") -> str:
    s = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    return s.value if s else default


def _user_to_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone_number=getattr(user, "phone_number", None),
        department=getattr(user, "department", None),
        is_active=user.is_active,
        is_verified=user.is_verified,
        is_approved=user.is_approved,
        avatar_url=avatar_url_for(user),
        roles=user.role_names(),
        created_at=user.created_at,
        last_login_at=user.last_login_at,
        profile=user.profile,
    )


@router.post("/register", response_model=UserOut)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    require_approval = _get_setting(db, "require_admin_approval", "true").lower() == "true"
    allow_public = _get_setting(db, "allow_public_registration", "true").lower() == "true"
    if not allow_public:
        raise HTTPException(status_code=403, detail="Public registration is disabled")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        hashed_password=get_password_hash(payload.password),
        is_active=True,
        is_verified=False,
        is_approved=not require_approval,  # auto-approve if not required
    )
    db.add(user)
    db.flush()
    db.add(Profile(user_id=user.id))

    member_role = db.query(Role).filter(Role.name == "MEMBER").first()
    if member_role:
        db.add(UserRole(user_id=user.id, role_id=member_role.id))

    # email verification token (logged in dev)
    verify_token = create_token(user.id, "verify_email", timedelta(days=2))
    print(f"[DEV] Email verification token for {email}: {verify_token}")
    print(f"[DEV] Verify URL: {settings.FRONTEND_URL}/verify-email?token={verify_token}")

    audit(db, actor_id=user.id, action="user.registered", resource_type="user", resource_id=user.id)
    db.commit()
    db.refresh(user)
    return _user_to_out(user)


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email, User.is_deleted == False).first()  # noqa: E712
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is inactive")
    # allow login even if not approved? better block with clear message
    if not user.is_approved and "SUPER_ADMIN" not in user.role_names():
        raise HTTPException(status_code=403, detail="Your account is pending admin approval")
    from datetime import datetime, timezone
    user.last_login_at = datetime.now(timezone.utc)
    audit(db, actor_id=user.id, action="user.login", resource_type="user", resource_id=user.id)
    db.commit()
    return TokenResponse(
        access_token=create_access_token(user.id),
        refresh_token=create_refresh_token(user.id),
    )


@router.post("/refresh", response_model=TokenResponse)
def refresh(payload: RefreshRequest, db: Session = Depends(get_db)):
    data = decode_token(payload.refresh_token)
    if not data or data.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    user = db.query(User).filter(User.id == data.get("sub"), User.is_deleted == False).first()  # noqa: E712
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")
    return TokenResponse(
        access_token=create_access_token(user.id),
        refresh_token=create_refresh_token(user.id),
    )


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return _user_to_out(current_user)


@router.post("/verify-email")
def verify_email(payload: VerifyEmailRequest, db: Session = Depends(get_db)):
    data = decode_token(payload.token)
    if not data or data.get("type") != "verify_email":
        raise HTTPException(status_code=400, detail="Invalid or expired verification token")
    user = db.query(User).filter(User.id == data.get("sub")).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.is_verified = True
    audit(db, actor_id=user.id, action="user.verified_email", resource_type="user", resource_id=user.id)
    db.commit()
    return {"message": "Email verified successfully"}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if user:
        token = create_token(user.id, "reset_password", timedelta(hours=1))
        print(f"[DEV] Password reset token for {email}: {token}")
        print(f"[DEV] Reset URL: {settings.FRONTEND_URL}/reset-password?token={token}")
        # In production, send email via SMTP. For now we log it.
    return {"message": "If the email exists, a reset link has been sent."}


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    data = decode_token(payload.token)
    if not data or data.get("type") != "reset_password":
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    user = db.query(User).filter(User.id == data.get("sub")).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.hashed_password = get_password_hash(payload.new_password)
    audit(db, actor_id=user.id, action="user.password_reset", resource_type="user", resource_id=user.id)
    db.commit()
    return {"message": "Password reset successfully"}


class AcceptInvitationRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


@router.post("/accept-invitation")
def accept_invitation(payload: AcceptInvitationRequest, db: Session = Depends(get_db)):
    token = (payload.token or "").strip()
    if not token:
        raise HTTPException(status_code=400, detail="Invalid or expired invitation link")
    inv = db.query(MemberInvitation).filter(MemberInvitation.token == token).first()
    if not inv:
        raise HTTPException(status_code=400, detail="Invalid or expired invitation link")
    now = datetime.now(timezone.utc)
    exp = inv.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if inv.status != "pending":
        raise HTTPException(status_code=400, detail=f"Invitation is {inv.status}")
    if exp < now:
        inv.status = "expired"
        db.commit()
        raise HTTPException(status_code=400, detail="Invitation has expired")
    user = db.query(User).filter(User.email == inv.email, User.is_deleted == False).first()  # noqa: E712
    if not user:
        raise HTTPException(status_code=404, detail="Invited user account not found")
    user.hashed_password = get_password_hash(payload.new_password)
    user.is_active = True
    user.is_verified = True
    user.is_approved = True
    if inv.phone_number and not user.phone_number:
        user.phone_number = inv.phone_number
    if inv.department and not user.department:
        user.department = inv.department
    inv.status = "accepted"
    inv.accepted_at = now
    inv.accepted_user_id = user.id
    audit(db, actor_id=user.id, action="member.invitation_accepted", resource_type="member_invitation", resource_id=inv.id)
    db.commit()
    return {"message": "Invitation accepted. You can now log in."}


@router.post("/change-password")
def change_password(payload: ChangePasswordRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    current_user.hashed_password = get_password_hash(payload.new_password)
    audit(db, actor_id=current_user.id, action="user.password_changed", resource_type="user", resource_id=current_user.id)
    db.commit()
    return {"message": "Password changed successfully"}
