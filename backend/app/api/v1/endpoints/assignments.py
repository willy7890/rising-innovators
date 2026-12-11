import json
import os
from datetime import datetime, timezone
from typing import List, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.database import get_db
from app.core.deps import get_current_active_user, require_roles
from app.models.learning import (
    Assignment,
    AssignmentEditHistory,
    AssignmentFile,
    ReviewCriteria,
    ReviewScore,
    Submission,
    SubmissionFile,
    SubmissionReview,
    SubmissionStatusHistory,
)
from app.models.user import Role, User, UserRole
from app.schemas.entities import (
    AssignmentCreate,
    AssignmentHistoryOut,
    AssignmentListOut,
    AssignmentOut,
    AssignmentUpdate,
    MySubmissionItem,
    PermanentDeleteRequest,
    ReviewCreate,
    SubmissionCenterItem,
    SubmissionCenterOut,
    SubmissionCreate,
    SubmissionDetailOut,
    SubmissionFileOut,
    SubmissionHistoryItem,
    SubmissionOut,
    SubmissionReviewItem,
    SubmissionStatsOut,
    SubmissionSubmitIn,
)
from app.services.notify import audit, create_notification
from app.services.storage import (
    SUBMISSION_ALLOWED_EXTENSIONS,
    SUBMISSION_MAX_FILE_SIZE,
    avatar_url_for,
    delete_local_upload,
    delete_stored,
    is_previewable_image,
    media_type_for,
    public_url_for_stored,
    resolve_stored_file,
    save_private_upload,
    save_upload,
    serve_stored,
)

ASSIGNMENT_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
ASSIGNMENT_IMAGE_MAX = 10 * 1024 * 1024  # 10MB per image

router = APIRouter()

# Staff who can read every submission and review it.
STAFF_ROLES = ("ADMIN", "SUPER_ADMIN", "REVIEWER", "COORDINATOR")
REVIEW_ROLES = STAFF_ROLES
# A submission may still be edited/uploaded to only while in one of these states.
EDITABLE_STATUSES = {"draft", "resubmission_required", "needs_improvement", "rejected"}
# Once submitted, the member can no longer alter the work.
LOCKED_STATUSES = {"submitted", "under_review", "accepted", "approved"}
STATUS_ALIASES = {"approved": "accepted", "needs_improvement": "resubmission_required"}
REVIEW_DECISIONS = {"submitted", "under_review", "accepted", "resubmission_required", "rejected"}


# --------------------------------------------------------------------------- helpers

def _is_staff(user: User) -> bool:
    return any(r in user.role_names() for r in STAFF_ROLES)


def _can_access(user: User, sub: Submission) -> bool:
    return sub.user_id == user.id or _is_staff(user)


def _normalize_status(status: str) -> str:
    return STATUS_ALIASES.get(status, status)


ASSIGNMENT_STATUSES = {"draft", "published", "closed", "archived"}
ASSIGNMENT_MANAGERS = ("ADMIN", "COORDINATOR", "SUPER_ADMIN")
# Fields whose change can affect students who already submitted work.
MATERIAL_ASSIGNMENT_FIELDS = {
    "title", "description", "instructions", "category", "attachment_url",
    "due_date", "max_score", "target_type", "target_id",
}


def _assignment_counts(db: Session, assignment_ids: List[str]) -> dict:
    counts = {aid: {"submission_count": 0, "attachment_count": 0, "review_count": 0} for aid in assignment_ids}
    if not assignment_ids:
        return counts
    for aid, n in db.query(Submission.assignment_id, func.count(Submission.id)).filter(
        Submission.assignment_id.in_(assignment_ids)
    ).group_by(Submission.assignment_id).all():
        counts[aid]["submission_count"] = n
    for aid, n in db.query(Submission.assignment_id, func.count(SubmissionFile.id)).join(
        Submission, Submission.id == SubmissionFile.submission_id
    ).filter(Submission.assignment_id.in_(assignment_ids)).group_by(Submission.assignment_id).all():
        counts[aid]["attachment_count"] = n
    for aid, n in db.query(Submission.assignment_id, func.count(SubmissionReview.id)).join(
        Submission, Submission.id == SubmissionReview.submission_id
    ).filter(Submission.assignment_id.in_(assignment_ids)).group_by(Submission.assignment_id).all():
        counts[aid]["review_count"] = n
    return counts


def _assignment_file_out(f: AssignmentFile):
    url = public_url_for_stored(f.file_path)
    # For local legacy uploads that are not under /uploads/, public_url_for_stored may
    # return None; fall back to the stored path if it's already a URL.
    if not url:
        url = f.file_path if (f.file_path or "").startswith(("http://", "https://")) else ""
    from app.schemas.entities import AssignmentFileOut
    return AssignmentFileOut(
        id=f.id,
        file_name=f.file_name,
        file_type=f.file_type,
        file_size=f.file_size,
        is_image=True,
        url=url or "",
    )


def _assignment_out(a: Assignment, counts: Optional[dict] = None, include_files: bool = True) -> AssignmentOut:
    # Prevent Pydantic from validating ORM files (missing computed url/is_image).
    files_rel = []
    try:
        if "files" in getattr(a, "__dict__", {}):
            files_rel = list(a.__dict__.get("files") or [])
        elif hasattr(a, "files"):
            # If not loaded in __dict__, try to read; may be a lazy load
            files_rel = list(a.files)
    except Exception:
        files_rel = []
    # Temporarily hide files from attribute access during validation
    had_files = hasattr(a, "files")
    old_files = None
    if had_files:
        try:
            old_files = a.files
            # Remove from dict to avoid validation issues
            if "files" in a.__dict__:
                del a.__dict__["files"]
        except Exception:
            pass
    try:
        out = AssignmentOut.model_validate(a)
    finally:
        # Restore
        if had_files and old_files is not None:
            try:
                a.files = old_files
            except Exception:
                pass
    if counts:
        out.submission_count = counts.get("submission_count", 0)
        out.attachment_count = counts.get("attachment_count", 0)
        out.review_count = counts.get("review_count", 0)
    if include_files:
        out.files = [_assignment_file_out(f) for f in sorted(files_rel, key=lambda x: getattr(x, "created_at", None) or datetime.min)]
    else:
        out.files = []
    return out


def _serialize_value(v):
    if isinstance(v, datetime):
        return v.isoformat()
    return v


def _record_history(db: Session, a: Assignment, actor: User, action: str, changed: Optional[dict] = None, summary: Optional[str] = None) -> None:
    db.add(AssignmentEditHistory(
        assignment_id=a.id,
        actor_id=actor.id,
        action=action,
        changed_fields=json.dumps(changed, default=str) if changed else None,
        summary=summary,
    ))


def _submitted_count(db: Session, assignment_id: str) -> int:
    return db.query(func.count(Submission.id)).filter(
        Submission.assignment_id == assignment_id, Submission.status != "draft"
    ).scalar() or 0


def _apply_assignment_update(db: Session, a: Assignment, data: dict, actor: User) -> dict:
    """Apply assignment-field changes only.

    Submissions, submission files, reviews/feedback, review scores and
    review criteria are never touched here, so editing a published
    assignment cannot delete or alter student work or grades.
    Returns the changed-fields dict {field: [old, new]}.
    """
    acknowledge = bool(data.pop("acknowledge_impact", False))
    changed: dict = {}
    raw_values: dict = {}
    for field, new_val in data.items():
        old_val = getattr(a, field)
        if old_val != new_val:
            changed[field] = [_serialize_value(old_val), _serialize_value(new_val)]
            raw_values[field] = new_val

    if not changed:
        return changed

    submitted = _submitted_count(db, a.id)
    leaves_published = (
        "status" in changed and changed["status"][0] == "published" and changed["status"][1] != "published"
    )
    material = any(f in MATERIAL_ASSIGNMENT_FIELDS for f in changed) or leaves_published
    if material and submitted and not acknowledge:
        raise HTTPException(
            status_code=409,
            detail=(
                f"This assignment already has {submitted} submitted submission(s). "
                "The change may affect students who have already submitted. "
                "Review the impact and confirm to proceed."
            ),
        )

    for field, new_val in raw_values.items():
        setattr(a, field, new_val)

    action = "status_changed" if set(changed) == {"status"} else "updated"
    summary = "Changed fields: " + ", ".join(sorted(changed))
    _record_history(db, a, actor, action, changed, summary)
    audit(db, actor_id=actor.id, action=f"assignment.{action}", resource_type="assignment", resource_id=a.id, details=summary)

    if material and submitted:
        recipient_ids = [
            row[0] for row in db.query(Submission.user_id).filter(
                Submission.assignment_id == a.id, Submission.status != "draft"
            ).distinct().all()
        ]
        for uid in recipient_ids:
            if uid != actor.id:
                create_notification(
                    db, user_id=uid, type="assignment",
                    title="Assignment updated",
                    message=f"The assignment “{a.title}” was updated by an administrator ({summary}). Please check the latest instructions.",
                    link=f"/dashboard/assignments/{a.id}", actor_id=actor.id,
                )
    return changed


def _get_assignment_any(db: Session, assignment_id: str) -> Assignment:
    """Fetch including legacy soft-deleted (pre-archive-redesign) rows."""
    a = db.query(Assignment).filter(Assignment.id == assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found")
    return a


def _file_out(f: SubmissionFile) -> SubmissionFileOut:
    base = f"/assignments/submissions/{f.submission_id}/files/{f.id}"
    ext = os.path.splitext(f.file_path or "")[1].lower()
    return SubmissionFileOut(
        id=f.id,
        file_name=f.file_name,
        file_type=f.file_type,
        file_size=f.file_size,
        storage_backend=getattr(f, "storage_backend", "local") or "local",
        storage_key=getattr(f, "storage_key", None),
        is_image=is_previewable_image(f.file_path),
        content_url=f"{base}/content",
        download_url=f"{base}/content?download=1",
    )


def _review_item(r: SubmissionReview) -> SubmissionReviewItem:
    reviewer = r.reviewer
    return SubmissionReviewItem(
        id=r.id,
        status=_normalize_status(r.status),
        score=r.score,
        feedback=r.feedback,
        created_at=r.created_at,
        reviewer_id=r.reviewer_id,
        reviewer_name=reviewer.full_name if reviewer else None,
        reviewer_avatar_url=avatar_url_for(reviewer) if reviewer else None,
    )


def _history_item(h: SubmissionStatusHistory) -> SubmissionHistoryItem:
    return SubmissionHistoryItem(
        id=h.id,
        status=_normalize_status(h.status),
        note=h.note,
        changed_by=h.changed_by,
        changed_by_name=h.changed_by_user.full_name if h.changed_by_user else None,
        created_at=h.created_at,
    )


def _latest_review(sub: Submission) -> Optional[SubmissionReview]:
    if not sub.reviews:
        return None
    return max(sub.reviews, key=lambda r: r.created_at)


def _center_item(sub: Submission) -> SubmissionCenterItem:
    latest = _latest_review(sub)
    return SubmissionCenterItem(
        id=sub.id,
        assignment_id=sub.assignment_id,
        version=sub.version,
        status=_normalize_status(sub.status),
        description=sub.description,
        github_url=sub.github_url,
        submitted_at=sub.submitted_at,
        created_at=sub.created_at,
        user={
            "id": sub.user.id,
            "full_name": sub.user.full_name,
            "email": sub.user.email,
            "avatar_url": avatar_url_for(sub.user),
            "roles": sub.user.role_names(),
        },
        assignment={
            "id": sub.assignment.id,
            "title": sub.assignment.title,
            "description": sub.assignment.description,
            "instructions": sub.assignment.instructions,
            "due_date": sub.assignment.due_date,
            "max_score": sub.assignment.max_score,
            "status": sub.assignment.status,
        },
        files=[_file_out(f) for f in sorted(sub.files, key=lambda x: x.created_at)],
        latest_review=_review_item(latest) if latest else None,
    )


def _detail_out(sub: Submission, viewer: User) -> SubmissionDetailOut:
    base = _center_item(sub)
    return SubmissionDetailOut(
        **base.model_dump(),
        reviews=[_review_item(r) for r in sorted(sub.reviews, key=lambda x: x.created_at, reverse=True)],
        history=[_history_item(h) for h in sub.status_history],
        can_review=_is_staff(viewer),
        is_owner=sub.user_id == viewer.id,
    )


def _my_item(sub: Submission) -> MySubmissionItem:
    latest = _latest_review(sub)
    return MySubmissionItem(
        id=sub.id,
        assignment_id=sub.assignment_id,
        assignment_title=sub.assignment.title if sub.assignment else None,
        version=sub.version,
        status=_normalize_status(sub.status),
        description=sub.description,
        github_url=sub.github_url,
        submitted_at=sub.submitted_at,
        created_at=sub.created_at,
        files=[_file_out(f) for f in sorted(sub.files, key=lambda x: x.created_at)],
        latest_review=_review_item(latest) if latest else None,
        can_resubmit=sub.status not in LOCKED_STATUSES,
    )


def _submission_query(db: Session):
    return db.query(Submission).options(
        joinedload(Submission.user),
        joinedload(Submission.assignment),
        selectinload(Submission.files),
        selectinload(Submission.reviews).selectinload(SubmissionReview.reviewer),
        selectinload(Submission.status_history).selectinload(SubmissionStatusHistory.changed_by_user),
    )


def _get_submission_or_404(db: Session, submission_id: str) -> Submission:
    sub = _submission_query(db).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    return sub


def _add_history(db: Session, sub: Submission, status: str, actor_id: Optional[str], note: Optional[str] = None) -> None:
    db.add(SubmissionStatusHistory(submission_id=sub.id, status=status, changed_by=actor_id, note=note))


def _notify_staff(db: Session, sub: Submission, actor: User) -> None:
    staff = (
        db.query(User)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .filter(Role.name.in_(STAFF_ROLES), User.is_active == True, User.is_deleted == False)  # noqa: E712
        .all()
    )
    seen: set[str] = set()
    for member in staff:
        if member.id in seen or member.id == actor.id:
            continue
        seen.add(member.id)
        create_notification(
            db,
            user_id=member.id,
            type="submission",
            title="New assignment submission",
            message=f"{actor.full_name} submitted “{sub.assignment.title}”.",
            link=f"/admin/submissions?open={sub.id}",
            actor_id=actor.id,
        )


def _finalize_submission(db: Session, sub: Submission, actor: User) -> Submission:
    """Move a draft/resubmission into the submitted state, with validation."""
    if sub.status in LOCKED_STATUSES:
        raise HTTPException(status_code=409, detail="This submission has already been submitted")
    if sub.assignment.status != "published":
        raise HTTPException(status_code=400, detail="Assignment is not accepting submissions")

    has_files = db.query(SubmissionFile.id).filter(SubmissionFile.submission_id == sub.id).first() is not None
    has_text = bool((sub.description or "").strip()) or bool((sub.github_url or "").strip())
    if not has_files and not has_text:
        raise HTTPException(status_code=400, detail="Add a written answer or at least one attachment before submitting")

    sub.status = "submitted"
    sub.submitted_at = datetime.now(timezone.utc)
    _add_history(db, sub, "submitted", actor.id, "Submitted by member")
    audit(db, actor_id=actor.id, action="submission.submitted", resource_type="submission", resource_id=sub.id,
          details=f"assignment={sub.assignment_id},version={sub.version}")
    create_notification(
        db,
        user_id=actor.id,
        type="review",
        title="Submission received",
        message=f"Your submission for “{sub.assignment.title}” was received and is awaiting review.",
        link=f"/dashboard/assignments/{sub.assignment_id}",
        actor_id=actor.id,
    )
    _notify_staff(db, sub, actor)
    return sub


# --------------------------------------------------------------------------- assignments

@router.post("/", response_model=AssignmentOut)
def create_assignment(payload: AssignmentCreate, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    data = payload.model_dump(exclude={"criteria"})
    a = Assignment(**data, created_by=current_user.id)
    db.add(a)
    db.flush()
    for c in payload.criteria:
        db.add(ReviewCriteria(assignment_id=a.id, **c.model_dump()))
    _record_history(db, a, current_user, "created", summary=f"Assignment created with status {a.status}")
    audit(db, actor_id=current_user.id, action="assignment.created", resource_type="assignment", resource_id=a.id)
    db.commit()
    db.refresh(a)
    # notify members
    if a.status == "published" and a.target_type == "all":
        members = db.query(User).filter(User.is_active == True, User.is_approved == True, User.is_deleted == False).all()  # noqa: E712
        for m in members:
            if m.id != current_user.id:
                create_notification(db, user_id=m.id, type="assignment",
                                    title="New assignment",
                                    message=f"New assignment posted: {a.title}",
                                    link=f"/dashboard/assignments/{a.id}")
        db.commit()
    a = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.id == a.id).first()
    return _assignment_out(a)


@router.get("/", response_model=List[AssignmentOut])
def list_assignments(
    q: Optional[str] = None,
    category: Optional[str] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    query = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.is_deleted == False).order_by(Assignment.created_at.desc())  # noqa: E712
    is_staff = any(r in current_user.role_names() for r in ["SUPER_ADMIN", "ADMIN", "COORDINATOR", "REVIEWER"])
    if not is_staff:
        # Members only ever see published assignments (never draft/closed/archived).
        query = query.filter(Assignment.status == "published")
    elif status:
        if status not in ASSIGNMENT_STATUSES:
            raise HTTPException(status_code=400, detail=f"Unknown assignment status: {status}")
        query = query.filter(Assignment.status == status)
    if category:
        query = query.filter(Assignment.category == category)
    if q:
        like = f"%{q}%"
        query = query.filter(or_(Assignment.title.ilike(like), Assignment.description.ilike(like)))
    return [_assignment_out(a) for a in query.all()]


# ---------------------------------------------------------------- submission routes
# NOTE: these must be declared before /{assignment_id} so literal paths win.

@router.get("/submissions/my", response_model=List[MySubmissionItem])
def my_submissions(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    subs = (
        _submission_query(db)
        .filter(Submission.user_id == current_user.id)
        .order_by(Submission.created_at.desc())
        .all()
    )
    return [_my_item(s) for s in subs]


@router.get("/submissions/pending", response_model=List[SubmissionCenterItem])
def pending_submissions(db: Session = Depends(get_db), current_user: User = Depends(require_roles(*REVIEW_ROLES))):
    subs = (
        _submission_query(db)
        .filter(Submission.status.in_(["submitted", "under_review"]))
        .order_by(Submission.submitted_at.asc())
        .all()
    )
    return [_center_item(s) for s in subs]


@router.get("/submissions/center", response_model=SubmissionCenterOut)
def submissions_center(
    status: str = "all",
    q: Optional[str] = None,
    sort: str = "newest",
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*STAFF_ROLES)),
):
    """Centralized, admin-only review queue with filtering, search and stats."""
    stats_q = (
        db.query(Submission.status, func.count(Submission.id))
        .filter(Submission.status != "draft")
        .group_by(Submission.status)
        .all()
    )
    counts: dict[str, int] = {}
    for raw_status, count in stats_q:
        key = _normalize_status(raw_status)
        counts[key] = counts.get(key, 0) + count

    stats = SubmissionStatsOut(
        total=sum(counts.values()),
        new=counts.get("submitted", 0),
        pending=counts.get("submitted", 0) + counts.get("under_review", 0),
        under_review=counts.get("under_review", 0),
        reviewed=(
            counts.get("accepted", 0)
            + counts.get("resubmission_required", 0)
            + counts.get("rejected", 0)
        ),
        accepted=counts.get("accepted", 0),
        resubmission_requested=counts.get("resubmission_required", 0),
        rejected=counts.get("rejected", 0),
    )

    query = _submission_query(db).filter(Submission.status != "draft")

    key = (status or "all").lower()
    if key in ("new", "submitted"):
        query = query.filter(Submission.status == "submitted")
    elif key == "pending":
        query = query.filter(Submission.status.in_(["submitted", "under_review"]))
    elif key == "under_review":
        query = query.filter(Submission.status == "under_review")
    elif key == "accepted":
        query = query.filter(Submission.status.in_(["accepted", "approved"]))
    elif key in ("resubmission", "resubmission_required"):
        query = query.filter(Submission.status.in_(["resubmission_required", "needs_improvement"]))
    elif key == "rejected":
        query = query.filter(Submission.status == "rejected")
    elif key == "reviewed":
        query = query.filter(Submission.status.in_([
            "accepted", "approved", "resubmission_required", "needs_improvement", "rejected",
        ]))

    term = (q or "").strip()
    if term:
        like = f"%{term}%"
        user_ids = db.query(User.id).filter(or_(User.full_name.ilike(like), User.email.ilike(like)))
        assignment_ids = db.query(Assignment.id).filter(Assignment.title.ilike(like))
        query = query.filter(or_(Submission.user_id.in_(user_ids), Submission.assignment_id.in_(assignment_ids)))

    order_col = func.coalesce(Submission.submitted_at, Submission.created_at)
    if (sort or "newest").lower() == "oldest":
        query = query.order_by(order_col.asc(), Submission.created_at.asc())
    else:
        query = query.order_by(order_col.desc(), Submission.created_at.desc())

    subs = query.all()
    return SubmissionCenterOut(items=[_center_item(s) for s in subs], stats=stats, total=len(subs))


@router.get("/submissions/{submission_id}", response_model=SubmissionDetailOut)
def get_submission(submission_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    sub = _get_submission_or_404(db, submission_id)
    if not _can_access(current_user, sub):
        raise HTTPException(status_code=403, detail="Not allowed to view this submission")
    return _detail_out(sub, current_user)


@router.post("/submissions/{submission_id}/submit", response_model=SubmissionOut)
def submit_submission(
    submission_id: str,
    payload: Optional[SubmissionSubmitIn] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_submission_or_404(db, submission_id)
    if sub.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only submit your own work")
    _finalize_submission(db, sub, current_user)
    if payload and payload.note:
        _add_history(db, sub, "submitted", current_user.id, payload.note)
    db.commit()
    db.refresh(sub)
    return SubmissionOut.model_validate(sub)


@router.post("/submissions/{submission_id}/files", response_model=SubmissionFileOut)
def upload_submission_file(
    submission_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_submission_or_404(db, submission_id)
    if sub.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only modify your own submission")
    if sub.status not in EDITABLE_STATUSES:
        raise HTTPException(status_code=400, detail="This submission is locked and can no longer be modified")

    meta = save_private_upload(
        file,
        folder=f"submissions/{submission_id}",
        allowed_extensions=SUBMISSION_ALLOWED_EXTENSIONS,
        max_size=SUBMISSION_MAX_FILE_SIZE,
    )
    sf = SubmissionFile(
        submission_id=submission_id,
        file_name=meta["file_name"],
        file_path=meta["file_path"],
        storage_backend=meta.get("storage_backend", "local"),
        storage_key=meta.get("storage_key"),
        file_type=meta["file_type"],
        file_size=meta["file_size"],
        uploaded_by=current_user.id,
    )
    db.add(sf)
    audit(db, actor_id=current_user.id, action="submission.file_uploaded", resource_type="submission",
          resource_id=submission_id, details=f"file={meta['file_name']}")
    db.commit()
    db.refresh(sf)
    return _file_out(sf)


@router.delete("/submissions/{submission_id}/files/{file_id}")
def delete_submission_file(
    submission_id: str,
    file_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_submission_or_404(db, submission_id)
    if sub.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only modify your own submission")
    if sub.status not in EDITABLE_STATUSES:
        raise HTTPException(status_code=400, detail="This submission is locked and can no longer be modified")
    sf = db.query(SubmissionFile).filter(SubmissionFile.id == file_id, SubmissionFile.submission_id == submission_id).first()
    if not sf:
        raise HTTPException(status_code=404, detail="Attachment not found")
    old_path = sf.file_path
    db.delete(sf)
    audit(db, actor_id=current_user.id, action="submission.file_removed", resource_type="submission",
          resource_id=submission_id, details=f"file={sf.file_name}")
    db.commit()
    delete_local_upload(old_path)
    return {"message": "Attachment removed"}


@router.get("/submissions/{submission_id}/files/{file_id}/content")
def get_submission_file(
    submission_id: str,
    file_id: str,
    download: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Authorization-checked raw file access. Private files never hit /uploads."""
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    if not _can_access(current_user, sub):
        raise HTTPException(status_code=403, detail="Not allowed to access this attachment")
    sf = db.query(SubmissionFile).filter(SubmissionFile.id == file_id, SubmissionFile.submission_id == submission_id).first()
    if not sf:
        raise HTTPException(status_code=404, detail="Attachment not found")

    # Stream from permanent storage (cloud bucket in production, local disk
    # in dev) — never from a browser URL. Missing object -> 404, not a
    # broken-image placeholder silently hiding data loss.
    media = media_type_for(sf.file_path, sf.file_type)
    inline_ok = media.startswith("image/") or media.startswith("video/") or media.startswith("audio/") \
        or media == "application/pdf" or media.startswith("text/")
    as_attachment = download or not inline_ok

    safe_ascii = "".join(c if 32 <= ord(c) < 127 and c not in '"\\' else "_" for c in (sf.file_name or "attachment"))
    encoded_name = quote(sf.file_name or "attachment", safe="")
    disposition = "attachment" if as_attachment else "inline"
    headers = {
        "Content-Disposition": f"{disposition}; filename=\"{safe_ascii}\"; filename*=UTF-8''{encoded_name}",
        "Cache-Control": "private, no-store, max-age=0",
    }
    resp = serve_stored(sf.file_path, media_type=media, filename=sf.file_name, inline=not as_attachment, extra_headers=headers)
    if resp is None:
        raise HTTPException(status_code=404, detail="Attachment file is missing from storage")
    return resp


@router.post("/submissions/{submission_id}/review", response_model=SubmissionDetailOut)
def review_submission(
    submission_id: str,
    payload: ReviewCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*REVIEW_ROLES)),
):
    sub = _get_submission_or_404(db, submission_id)
    decision = _normalize_status((payload.status or "").strip().lower())
    if decision not in REVIEW_DECISIONS:
        raise HTTPException(status_code=400, detail="Invalid review status")
    if decision in ("resubmission_required", "rejected") and not (payload.feedback or "").strip():
        raise HTTPException(status_code=400, detail="Feedback is required when requesting resubmission or rejecting a submission")
    if payload.score is not None:
        max_score = sub.assignment.max_score or 100
        if payload.score < 0 or payload.score > max_score:
            raise HTTPException(status_code=400, detail=f"Score must be between 0 and {max_score}")

    review = SubmissionReview(
        submission_id=sub.id,
        reviewer_id=current_user.id,
        status=decision,
        score=payload.score,
        feedback=payload.feedback,
    )
    db.add(review)
    db.flush()
    for s in payload.scores:
        db.add(ReviewScore(review_id=review.id, criteria_id=s.criteria_id, score=s.score, comment=s.comment))

    sub.status = decision
    _add_history(db, sub, decision, current_user.id, payload.feedback)
    audit(db, actor_id=current_user.id, action="submission.reviewed", resource_type="submission", resource_id=sub.id,
          details=f"status={decision},score={payload.score}")

    title_map = {
        "submitted": "Submission reopened",
        "under_review": "Submission under review",
        "accepted": "Submission accepted",
        "resubmission_required": "Resubmission requested",
        "rejected": "Submission rejected",
    }
    message_map = {
        "submitted": f"Your submission for “{sub.assignment.title}” is back in the review queue.",
        "under_review": f"Your submission for “{sub.assignment.title}” is now under review.",
        "accepted": f"Your submission for “{sub.assignment.title}” was accepted. Congratulations!",
        "resubmission_required": f"Resubmission requested for “{sub.assignment.title}”. Please review the feedback and submit again.",
        "rejected": f"Your submission for “{sub.assignment.title}” was not accepted. See the reviewer feedback for details.",
    }
    create_notification(
        db,
        user_id=sub.user_id,
        type="review",
        title=title_map[decision],
        message=message_map[decision],
        link=f"/dashboard/assignments/{sub.assignment_id}",
        actor_id=current_user.id,
    )
    db.commit()
    db.refresh(review)
    sub = _get_submission_or_404(db, submission_id)
    return _detail_out(sub, current_user)


# ---------------------------------------------------------------- assignment-specific
# Admin management routes declared before /{assignment_id} so literals win.

@router.get("/admin/list", response_model=AssignmentListOut)
def admin_list_assignments(
    status: Optional[str] = None,
    q: Optional[str] = None,
    category: Optional[str] = None,
    page: int = 1,
    page_size: int = 20,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS)),
):
    """Admin listing with status/search filters, pagination and per-assignment counts.

    Legacy rows archived before this redesign carry is_deleted=True with
    status='archived'; they are included under the Archived filter/counts.
    """
    page = max(1, page)
    page_size = min(max(1, page_size), 100)
    visible = or_(Assignment.is_deleted == False, Assignment.status == "archived")  # noqa: E712

    counts_by_status = {s: 0 for s in ASSIGNMENT_STATUSES}
    for st, n in db.query(Assignment.status, func.count(Assignment.id)).filter(visible).group_by(Assignment.status).all():
        if st in counts_by_status:
            counts_by_status[st] = n

    query = db.query(Assignment).options(selectinload(Assignment.files)).filter(visible)
    if status:
        if status not in ASSIGNMENT_STATUSES:
            raise HTTPException(status_code=400, detail=f"Unknown assignment status: {status}")
        query = query.filter(Assignment.status == status)
    else:
        query = query.filter(Assignment.is_deleted == False)  # noqa: E712
    if category:
        query = query.filter(Assignment.category == category)
    if q:
        like = f"%{q}%"
        query = query.filter(or_(Assignment.title.ilike(like), Assignment.description.ilike(like), Assignment.category.ilike(like)))

    total = query.with_entities(func.count(Assignment.id)).scalar() or 0
    rows = query.order_by(Assignment.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    counts = _assignment_counts(db, [a.id for a in rows])
    return AssignmentListOut(
        items=[_assignment_out(a, counts.get(a.id)) for a in rows],
        total=total,
        page=page,
        page_size=page_size,
        counts_by_status=counts_by_status,
    )


@router.get("/{assignment_id}", response_model=AssignmentOut)
def get_assignment(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    a = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.id == assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found")
    is_staff = any(r in current_user.role_names() for r in ["SUPER_ADMIN", "ADMIN", "COORDINATOR", "REVIEWER"])
    if a.is_deleted and not is_staff:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if a.status != "published" and not is_staff:
        raise HTTPException(status_code=403, detail="Not allowed to view this assignment")
    return _assignment_out(a)


@router.get("/{assignment_id}/impact")
def assignment_impact(
    assignment_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS)),
):
    """Counts shown in admin confirm dialogs before edit/archive/delete."""
    a = _get_assignment_any(db, assignment_id)
    counts = _assignment_counts(db, [a.id])[a.id]
    return {
        "assignment_id": a.id,
        "title": a.title,
        "status": a.status,
        "is_deleted": a.is_deleted,
        "created_at": a.created_at,
        **counts,
        "can_permanent_delete": counts["submission_count"] == 0,
        "reason": (
            "Permanent deletion is available: this assignment has no submissions."
            if counts["submission_count"] == 0
            else "Permanent deletion is blocked: submissions exist. Archive instead to preserve submissions, grades and feedback."
        ),
    }


@router.get("/{assignment_id}/history", response_model=List[AssignmentHistoryOut])
def assignment_history(
    assignment_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS)),
):
    a = _get_assignment_any(db, assignment_id)
    rows = (
        db.query(AssignmentEditHistory)
        .filter(AssignmentEditHistory.assignment_id == a.id)
        .order_by(AssignmentEditHistory.created_at.desc())
        .all()
    )
    return [
        AssignmentHistoryOut(
            id=h.id, assignment_id=h.assignment_id, actor_id=h.actor_id,
            actor_name=h.actor.full_name if h.actor else None,
            action=h.action, changed_fields=h.changed_fields, summary=h.summary,
            created_at=h.created_at,
        )
        for h in rows
    ]


@router.get("/{assignment_id}/files")
def list_assignment_files(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    a = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.id == assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found")
    is_staff = _is_staff(current_user)
    if a.is_deleted and not is_staff:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if a.status != "published" and not is_staff:
        raise HTTPException(status_code=403, detail="Not allowed to view this assignment")
    return [_assignment_file_out(f) for f in sorted(a.files, key=lambda x: x.created_at)]


@router.post("/{assignment_id}/files")
def upload_assignment_file(
    assignment_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS)),
):
    a = _get_assignment_any(db, assignment_id)
    meta = save_upload(
        file,
        folder=f"assignments/{assignment_id}",
        allowed_extensions=ASSIGNMENT_IMAGE_EXTENSIONS,
        max_size=ASSIGNMENT_IMAGE_MAX,
    )
    af = AssignmentFile(
        assignment_id=assignment_id,
        file_name=meta["file_name"],
        file_path=meta["file_path"],
        storage_backend=meta.get("storage_backend", "local"),
        storage_key=meta.get("storage_key"),
        file_type=meta["file_type"],
        file_size=meta["file_size"],
        uploaded_by=current_user.id,
    )
    db.add(af)
    audit(db, actor_id=current_user.id, action="assignment.file_uploaded", resource_type="assignment", resource_id=assignment_id,
          details=f"file={meta['file_name']}")
    db.commit()
    db.refresh(af)
    return _assignment_file_out(af)


@router.delete("/{assignment_id}/files/{file_id}")
def delete_assignment_file(
    assignment_id: str,
    file_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS)),
):
    a = _get_assignment_any(db, assignment_id)
    af = db.query(AssignmentFile).filter(AssignmentFile.id == file_id, AssignmentFile.assignment_id == assignment_id).first()
    if not af:
        raise HTTPException(status_code=404, detail="Attachment not found")
    old_path = af.file_path
    db.delete(af)
    audit(db, actor_id=current_user.id, action="assignment.file_removed", resource_type="assignment", resource_id=assignment_id,
          details=f"file={af.file_name}")
    db.commit()
    delete_stored(old_path)
    return {"message": "Image removed"}


@router.patch("/{assignment_id}", response_model=AssignmentOut)
def update_assignment(assignment_id: str, payload: AssignmentUpdate, db: Session = Depends(get_db), current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS))):
    a = _get_assignment_any(db, assignment_id)
    data = payload.model_dump(exclude_unset=True)
    data["acknowledge_impact"] = payload.acknowledge_impact
    _apply_assignment_update(db, a, data, current_user)
    db.commit()
    db.refresh(a)
    a = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.id == a.id).first()
    counts = _assignment_counts(db, [a.id]).get(a.id)
    return _assignment_out(a, counts)


@router.post("/{assignment_id}/status", response_model=AssignmentOut)
def set_assignment_status(assignment_id: str, payload: AssignmentUpdate, db: Session = Depends(get_db), current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS))):
    if not payload.status:
        raise HTTPException(status_code=400, detail="status is required")
    a = _get_assignment_any(db, assignment_id)
    _apply_assignment_update(db, a, {"status": payload.status, "acknowledge_impact": payload.acknowledge_impact}, current_user)
    db.commit()
    db.refresh(a)
    a = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.id == a.id).first()
    counts = _assignment_counts(db, [a.id]).get(a.id)
    return _assignment_out(a, counts)


@router.post("/{assignment_id}/archive", response_model=AssignmentOut)
def archive_assignment(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS))):
    """Archive: hidden from member listings, fully recoverable, submissions preserved."""
    a = _get_assignment_any(db, assignment_id)
    a.is_deleted = False  # normalize legacy soft-deleted rows to status-based archiving
    _apply_assignment_update(db, a, {"status": "archived", "acknowledge_impact": True}, current_user)
    db.commit()
    db.refresh(a)
    a = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.id == a.id).first()
    counts = _assignment_counts(db, [a.id]).get(a.id)
    return _assignment_out(a, counts)


@router.post("/{assignment_id}/restore", response_model=AssignmentOut)
def restore_assignment(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles(*ASSIGNMENT_MANAGERS))):
    """Restore an archived/closed/draft assignment back to Published."""
    a = _get_assignment_any(db, assignment_id)
    a.is_deleted = False
    _apply_assignment_update(db, a, {"status": "published", "acknowledge_impact": True}, current_user)
    db.commit()
    db.refresh(a)
    a = db.query(Assignment).options(selectinload(Assignment.files)).filter(Assignment.id == a.id).first()
    counts = _assignment_counts(db, [a.id]).get(a.id)
    return _assignment_out(a, counts)


@router.post("/{assignment_id}/permanent-delete")
def permanent_delete_assignment(
    assignment_id: str,
    payload: PermanentDeleteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("SUPER_ADMIN")),
):
    """Hard delete — Super Admin only, only when no submissions exist.

    With zero submissions the cascades can only remove this assignment's own
    criteria/targets. The audit log row (no FK to assignments) survives.
    """
    a = _get_assignment_any(db, assignment_id)
    counts = _assignment_counts(db, [a.id])[a.id]
    if counts["submission_count"] > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot permanently delete: {counts['submission_count']} submission(s) exist. Archive the assignment instead to preserve submissions, grades and feedback.",
        )
    if (payload.confirm_title or "").strip() != a.title:
        raise HTTPException(status_code=400, detail="Confirmation title does not match the assignment title.")
    audit(db, actor_id=current_user.id, action="assignment.deleted_permanently", resource_type="assignment",
          resource_id=a.id, details=f"title={a.title};counts={counts}")
    db.delete(a)
    db.commit()
    return {"message": "Assignment permanently deleted", "counts": counts}


@router.delete("/{assignment_id}")
def delete_assignment(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    """Legacy delete = archive (recoverable). Permanent deletion: POST /{id}/permanent-delete."""
    a = _get_assignment_any(db, assignment_id)
    a.is_deleted = False
    _apply_assignment_update(db, a, {"status": "archived", "acknowledge_impact": True}, current_user)
    db.commit()
    return {"message": "Assignment archived"}


@router.post("/{assignment_id}/submissions", response_model=SubmissionOut)
def create_submission(assignment_id: str, payload: SubmissionCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    a = db.query(Assignment).filter(Assignment.id == assignment_id, Assignment.is_deleted == False).first()  # noqa: E712
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if a.status != "published":
        raise HTTPException(status_code=400, detail="Assignment is not accepting submissions")

    last = (
        db.query(Submission)
        .filter(Submission.assignment_id == assignment_id, Submission.user_id == current_user.id)
        .order_by(Submission.version.desc())
        .first()
    )
    if last:
        if last.status == "draft":
            # Keep editing the same draft instead of creating accidental duplicates.
            if payload.description is not None:
                last.description = payload.description
            if payload.github_url is not None:
                last.github_url = payload.github_url
            if payload.status == "submitted":
                _finalize_submission(db, last, current_user)
            db.commit()
            db.refresh(last)
            return SubmissionOut.model_validate(last)
        if last.status in LOCKED_STATUSES:
            raise HTTPException(status_code=409, detail="You have already submitted this assignment. Wait for a review before submitting again.")
        # resubmission_required / rejected / needs_improvement -> new attempt
        version = last.version + 1
    else:
        version = 1

    sub = Submission(
        assignment_id=assignment_id,
        user_id=current_user.id,
        version=version,
        status="draft",
        description=payload.description,
        github_url=payload.github_url,
    )
    db.add(sub)
    db.flush()
    audit(db, actor_id=current_user.id, action="submission.created", resource_type="submission", resource_id=sub.id,
          details=f"assignment={assignment_id},version={version},status=draft")
    if payload.status == "submitted":
        _finalize_submission(db, sub, current_user)
    db.commit()
    db.refresh(sub)
    return SubmissionOut.model_validate(sub)


@router.get("/{assignment_id}/submissions", response_model=List[SubmissionCenterItem])
def list_assignment_submissions(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles(*STAFF_ROLES))):
    subs = (
        _submission_query(db)
        .filter(Submission.assignment_id == assignment_id)
        .order_by(Submission.created_at.desc())
        .all()
    )
    return [_center_item(s) for s in subs]
