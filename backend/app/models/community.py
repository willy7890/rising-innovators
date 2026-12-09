from datetime import datetime
from typing import Optional
from sqlalchemy import String, Boolean, ForeignKey, Text, DateTime, UniqueConstraint, Integer
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base
from app.models.base import TimestampMixin, SoftDeleteMixin, gen_uuid


class Discussion(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "discussions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(100), default="General Discussion")
    author_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Question(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "questions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    tags: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)  # comma-separated
    category: Mapped[str] = mapped_column(String(100), default="General Discussion")
    author_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    accepted_answer_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("answers.id", use_alter=True, name="fk_question_accepted_answer"), nullable=True)
    views_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    answers: Mapped[list["Answer"]] = relationship("Answer", back_populates="question", foreign_keys="Answer.question_id", cascade="all, delete-orphan")


class Answer(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "answers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    question_id: Mapped[str] = mapped_column(String(36), ForeignKey("questions.id", ondelete="CASCADE"), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    author_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    is_accepted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    question: Mapped["Question"] = relationship("Question", back_populates="answers", foreign_keys=[question_id])


class Vote(Base, TimestampMixin):
    __tablename__ = "votes"
    __table_args__ = (UniqueConstraint("user_id", "target_type", "target_id", name="uq_vote_user_target"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=gen_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    target_type: Mapped[str] = mapped_column(String(20), nullable=False)  # question, answer, discussion
    target_id: Mapped[str] = mapped_column(String(36), nullable=False)
    value: Mapped[int] = mapped_column(Integer, default=1)  # 1 upvote, -1 downvote
