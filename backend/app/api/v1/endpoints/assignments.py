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
    AssignmentOut,
    MySubmissionItem,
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
    delete_local_upload,
    is_previewable_image,
    media_type_for,
    resolve_stored_file,
    save_private_upload,
)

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


def _assignment_out(a: Assignment) -> AssignmentOut:
    return AssignmentOut.model_validate(a)


def _file_out(f: SubmissionFile) -> SubmissionFileOut:
    base = f"/assignments/submissions/{f.submission_id}/files/{f.id}"
    ext = os.path.splitext(f.file_path or "")[1].lower()
    return SubmissionFileOut(
        id=f.id,
        file_name=f.file_name,
        file_type=f.file_type,
        file_size=f.file_size,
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
        reviewer_avatar_url=reviewer.avatar_url if reviewer else None,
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
            "avatar_url": sub.user.avatar_url,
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
    return _assignment_out(a)


@router.get("/", response_model=List[AssignmentOut])
def list_assignments(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    q = db.query(Assignment).filter(Assignment.is_deleted == False).order_by(Assignment.created_at.desc())  # noqa: E712
    if not any(r in current_user.role_names() for r in ["SUPER_ADMIN", "ADMIN", "COORDINATOR", "REVIEWER"]):
        q = q.filter(Assignment.status == "published")
    return [_assignment_out(a) for a in q.all()]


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

    path = resolve_stored_file(sf.file_path)
    if not path:
        raise HTTPException(status_code=404, detail="Attachment file is missing from storage")

    media = media_type_for(path, sf.file_type)
    inline_ok = media.startswith("image/") or media.startswith("video/") or media.startswith("audio/") \
        or media == "application/pdf" or media.startswith("text/")
    as_attachment = download or not inline_ok

    safe_ascii = "".join(c if 32 <= ord(c) < 127 and c not in '"\\' else "_" for c in (sf.file_name or "attachment"))
    encoded_name = quote(sf.file_name or "attachment", safe="")
    disposition = "attachment" if as_attachment else "inline"
    headers = {
        "Content-Disposition": f"{disposition}; filename=\"{safe_ascii}\"; filename*=UTF-8''{encoded_name}",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, max-age=0",
    }
    return FileResponse(path, media_type=media, headers=headers)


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

@router.get("/{assignment_id}", response_model=AssignmentOut)
def get_assignment(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    a = db.query(Assignment).filter(Assignment.id == assignment_id, Assignment.is_deleted == False).first()  # noqa: E712
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if a.status != "published" and not any(r in current_user.role_names() for r in ["SUPER_ADMIN", "ADMIN", "COORDINATOR", "REVIEWER"]):
        raise HTTPException(status_code=403, detail="Not allowed to view this assignment")
    return _assignment_out(a)


@router.patch("/{assignment_id}", response_model=AssignmentOut)
def update_assignment(assignment_id: str, payload: AssignmentCreate, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "COORDINATOR", "SUPER_ADMIN"))):
    a = db.query(Assignment).filter(Assignment.id == assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found")
    for k, v in payload.model_dump(exclude={"criteria"}).items():
        setattr(a, k, v)
    audit(db, actor_id=current_user.id, action="assignment.updated", resource_type="assignment", resource_id=a.id)
    db.commit()
    db.refresh(a)
    return _assignment_out(a)


@router.delete("/{assignment_id}")
def delete_assignment(assignment_id: str, db: Session = Depends(get_db), current_user: User = Depends(require_roles("ADMIN", "SUPER_ADMIN"))):
    a = db.query(Assignment).filter(Assignment.id == assignment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assignment not found")
    a.is_deleted = True
    a.status = "archived"
    audit(db, actor_id=current_user.id, action="assignment.archived", resource_type="assignment", resource_id=a.id)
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
