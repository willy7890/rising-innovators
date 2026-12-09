from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List, Optional

from app.core.database import get_db
from app.core.deps import get_current_active_user, require_roles
from app.models.user import User
from app.models.community import Question, Answer, Vote, Discussion
from app.schemas.entities import QuestionCreate, QuestionOut, AnswerCreate, AnswerOut, DiscussionCreate, DiscussionOut
from app.services.notify import audit, create_notification

router = APIRouter()


# Questions
@router.post("/questions", response_model=QuestionOut)
def create_question(payload: QuestionCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    q = Question(**payload.model_dump(), author_id=current_user.id)
    db.add(q)
    audit(db, actor_id=current_user.id, action="question.created", resource_type="question", resource_id=q.id)
    db.commit()
    db.refresh(q)
    return QuestionOut.model_validate(q)


@router.get("/questions", response_model=List[QuestionOut])
def list_questions(q: Optional[str] = None, category: Optional[str] = None, tag: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(Question).filter(Question.is_deleted == False)  # noqa: E712
    if q:
        like = f"%{q}%"
        query = query.filter((Question.title.ilike(like)) | (Question.body.ilike(like)))
    if category:
        query = query.filter(Question.category == category)
    if tag:
        query = query.filter(Question.tags.ilike(f"%{tag}%"))
    return [QuestionOut.model_validate(x) for x in query.order_by(Question.created_at.desc()).limit(200).all()]


@router.get("/questions/{question_id}", response_model=QuestionOut)
def get_question(question_id: str, db: Session = Depends(get_db)):
    q = db.query(Question).filter(Question.id == question_id, Question.is_deleted == False).first()  # noqa: E712
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    q.views_count = (q.views_count or 0) + 1
    db.commit()
    db.refresh(q)
    return QuestionOut.model_validate(q)


@router.post("/questions/{question_id}/answers", response_model=AnswerOut)
def create_answer(question_id: str, payload: AnswerCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    q = db.query(Question).filter(Question.id == question_id, Question.is_deleted == False).first()  # noqa: E712
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    a = Answer(question_id=question_id, body=payload.body, author_id=current_user.id)
    db.add(a)
    audit(db, actor_id=current_user.id, action="answer.created", resource_type="answer", resource_id=a.id)
    if q.author_id != current_user.id:
        create_notification(db, user_id=q.author_id, type="answer", title="New answer to your question",
                            message=f"Someone answered: {q.title}", link=f"/dashboard/questions/{q.id}")
    db.commit()
    db.refresh(a)
    return AnswerOut.model_validate(a)


@router.get("/questions/{question_id}/answers", response_model=List[AnswerOut])
def list_answers(question_id: str, db: Session = Depends(get_db)):
    answers = db.query(Answer).filter(Answer.question_id == question_id, Answer.is_deleted == False).order_by(Answer.is_accepted.desc(), Answer.created_at.asc()).all()  # noqa: E712
    return [AnswerOut.model_validate(a) for a in answers]


@router.post("/questions/{question_id}/accept/{answer_id}")
def accept_answer(question_id: str, answer_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    q = db.query(Question).filter(Question.id == question_id).first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    if q.author_id != current_user.id and not any(r in current_user.role_names() for r in ["ADMIN", "SUPER_ADMIN", "MODERATOR"]):
        raise HTTPException(status_code=403, detail="Only the question author can accept an answer")
    a = db.query(Answer).filter(Answer.id == answer_id, Answer.question_id == question_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Answer not found")
    # clear previous
    for ans in db.query(Answer).filter(Answer.question_id == question_id).all():
        ans.is_accepted = False
    a.is_accepted = True
    q.accepted_answer_id = a.id
    create_notification(db, user_id=a.author_id, type="answer_accepted", title="Your answer was accepted",
                        message=f"Your answer was accepted for: {q.title}", link=f"/dashboard/questions/{q.id}")
    db.commit()
    return {"message": "Answer accepted"}


@router.post("/questions/{question_id}/vote")
def vote_question(question_id: str, value: int = 1, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    if value not in (1, -1):
        raise HTTPException(status_code=400, detail="Vote must be 1 or -1")
    q = db.query(Question).filter(Question.id == question_id).first()
    if not q:
        raise HTTPException(status_code=404, detail="Question not found")
    v = db.query(Vote).filter(Vote.user_id == current_user.id, Vote.target_type == "question", Vote.target_id == question_id).first()
    if v:
        if v.value == value:
            db.delete(v)  # toggle off
            db.commit()
            return {"message": "Vote removed"}
        v.value = value
    else:
        db.add(Vote(user_id=current_user.id, target_type="question", target_id=question_id, value=value))
    db.commit()
    return {"message": "Vote recorded"}


# Discussions
@router.post("/discussions", response_model=DiscussionOut)
def create_discussion(payload: DiscussionCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    d = Discussion(**payload.model_dump(), author_id=current_user.id)
    db.add(d)
    audit(db, actor_id=current_user.id, action="discussion.created", resource_type="discussion", resource_id=d.id)
    db.commit()
    db.refresh(d)
    return DiscussionOut.model_validate(d)


@router.get("/discussions", response_model=List[DiscussionOut])
def list_discussions(category: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(Discussion).filter(Discussion.is_deleted == False)  # noqa: E712
    if category:
        query = query.filter(Discussion.category == category)
    return [DiscussionOut.model_validate(d) for d in query.order_by(Discussion.is_pinned.desc(), Discussion.created_at.desc()).limit(100).all()]
