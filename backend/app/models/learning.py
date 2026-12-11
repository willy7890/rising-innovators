from datetime import datetime
from typing import Optional
from sqlalchemy import String, Boolean, ForeignKey, Text, DateTime, Integer, Float, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base import TimestampMixin, SoftDeleteMixin, gen_uuid


class Assignment(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "assignments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    instructions: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    due_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    max_score: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    priority: Mapped[str] = mapped_column(String(20), default="medium")  # low, medium, high
    status: Mapped[str] = mapped_column(String(20), default="published")  # draft, published, closed, archived
    category: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    target_type: Mapped[str] = mapped_column(String(20), default="all")  # all, group, user
    target_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    created_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)

    submissions: Mapped[list["Submission"]] = relationship("Submission", back_populates="assignment", cascade="all, delete-orphan")
    criteria: Mapped[list["ReviewCriteria"]] = relationship("ReviewCriteria", back_populates="assignment", cascade="all, delete-orphan")
    targets: Mapped[list["AssignmentTarget"]] = relationship("AssignmentTarget", back_populates="assignment", cascade="all, delete-orphan")
    edit_history: Mapped[list["AssignmentEditHistory"]] = relationship(
        "AssignmentEditHistory", back_populates="assignment", cascade="all, delete-orphan",
        order_by="AssignmentEditHistory.created_at",
    )
    files: Mapped[list["AssignmentFile"]] = relationship("AssignmentFile", back_populates="assignment", cascade="all, delete-orphan", order_by="AssignmentFile.created_at")


class AssignmentEditHistory(Base, TimestampMixin):
    """Who changed a (possibly published) assignment, when, and what fields changed.

    Append-only audit trail for admin edits/status changes. Written in the
    same transaction as the change itself; never edited afterwards.
    """

    __tablename__ = "assignment_edit_history"
    __table_args__ = (Index("ix_assignment_edit_history_assignment", "assignment_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    assignment_id: Mapped[str] = mapped_column(String(36), ForeignKey("assignments.id", ondelete="CASCADE"), nullable=False)
    actor_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id"), nullable=True)
    action: Mapped[str] = mapped_column(String(50), nullable=False)  # created, updated, status_changed, archived, restored, deleted
    changed_fields: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # JSON {field: [old, new]}
    summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    assignment: Mapped["Assignment"] = relationship("Assignment", back_populates="edit_history")
    actor: Mapped[Optional["User"]] = relationship("User", foreign_keys=[actor_id])


class AssignmentFile(Base, TimestampMixin):
    """Images/files attached to an assignment by admins (stored permanently)."""

    __tablename__ = "assignment_files"
    __table_args__ = (Index("ix_assignment_files_assignment", "assignment_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    assignment_id: Mapped[str] = mapped_column(String(36), ForeignKey("assignments.id", ondelete="CASCADE"), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_path: Mapped[str] = mapped_column(String(500), nullable=False)  # "s3/<key>" or "/uploads/..." or "https://..."
    storage_backend: Mapped[str] = mapped_column(String(20), default="local", nullable=False)
    storage_key: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    file_type: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    file_size: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    uploaded_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)

    assignment: Mapped["Assignment"] = relationship("Assignment", back_populates="files")


class AssignmentTarget(Base, TimestampMixin):
    __tablename__ = "assignment_targets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    assignment_id: Mapped[str] = mapped_column(String(36), ForeignKey("assignments.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    group_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)

    assignment: Mapped["Assignment"] = relationship("Assignment", back_populates="targets")


class Submission(Base, TimestampMixin):
    __tablename__ = "submissions"
    __table_args__ = (
        Index("ix_submissions_assignment_user", "assignment_id", "user_id"),
        Index("ix_submissions_status", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    assignment_id: Mapped[str] = mapped_column(String(36), ForeignKey("assignments.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="draft")  # draft, submitted, under_review, accepted, resubmission_required, rejected
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    github_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    submitted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    assignment: Mapped["Assignment"] = relationship("Assignment", back_populates="submissions")
    user: Mapped["User"] = relationship("User", foreign_keys=[user_id])
    files: Mapped[list["SubmissionFile"]] = relationship("SubmissionFile", back_populates="submission", cascade="all, delete-orphan")
    reviews: Mapped[list["SubmissionReview"]] = relationship("SubmissionReview", back_populates="submission", cascade="all, delete-orphan")
    status_history: Mapped[list["SubmissionStatusHistory"]] = relationship(
        "SubmissionStatusHistory", back_populates="submission", cascade="all, delete-orphan",
        order_by="SubmissionStatusHistory.created_at",
    )


class SubmissionFile(Base, TimestampMixin):
    __tablename__ = "submission_files"
    __table_args__ = (Index("ix_submission_files_submission", "submission_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    submission_id: Mapped[str] = mapped_column(String(36), ForeignKey("submissions.id", ondelete="CASCADE"), nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Permanent storage reference: "s3/<key>" for cloud objects, legacy local
    # paths ("private/...", "/uploads/...") for pre-migration rows.
    file_path: Mapped[str] = mapped_column(String(500), nullable=False)
    storage_backend: Mapped[str] = mapped_column(String(20), default="local", nullable=False)
    storage_key: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    file_type: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    file_size: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    uploaded_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)

    submission: Mapped["Submission"] = relationship("Submission", back_populates="files")


class ReviewCriteria(Base, TimestampMixin):
    __tablename__ = "review_criteria"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    assignment_id: Mapped[str] = mapped_column(String(36), ForeignKey("assignments.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    max_points: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    weight: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)

    assignment: Mapped["Assignment"] = relationship("Assignment", back_populates="criteria")


class SubmissionReview(Base, TimestampMixin):
    __tablename__ = "submission_reviews"
    __table_args__ = (Index("ix_submission_reviews_submission", "submission_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    submission_id: Mapped[str] = mapped_column(String(36), ForeignKey("submissions.id", ondelete="CASCADE"), nullable=False)
    reviewer_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False)  # accepted, under_review, resubmission_required, rejected
    score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    feedback: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    submission: Mapped["Submission"] = relationship("Submission", back_populates="reviews")
    reviewer: Mapped["User"] = relationship("User", foreign_keys=[reviewer_id])
    scores: Mapped[list["ReviewScore"]] = relationship("ReviewScore", back_populates="review", cascade="all, delete-orphan")


class ReviewScore(Base, TimestampMixin):
    __tablename__ = "review_scores"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    review_id: Mapped[str] = mapped_column(String(36), ForeignKey("submission_reviews.id", ondelete="CASCADE"), nullable=False)
    criteria_id: Mapped[str] = mapped_column(String(36), ForeignKey("review_criteria.id", ondelete="CASCADE"), nullable=False)
    score: Mapped[float] = mapped_column(Float, nullable=False)
    comment: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    review: Mapped["SubmissionReview"] = relationship("SubmissionReview", back_populates="scores")


class SubmissionStatusHistory(Base, TimestampMixin):
    """Immutable-ish audit trail of a submission's status changes."""

    __tablename__ = "submission_status_history"
    __table_args__ = (Index("ix_submission_status_history_submission", "submission_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    submission_id: Mapped[str] = mapped_column(String(36), ForeignKey("submissions.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False)
    changed_by: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id"), nullable=True)
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    submission: Mapped["Submission"] = relationship("Submission", back_populates="status_history")
    changed_by_user: Mapped[Optional["User"]] = relationship("User", foreign_keys=[changed_by])
