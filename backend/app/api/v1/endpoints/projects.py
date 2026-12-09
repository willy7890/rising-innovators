from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime, timezone
import re

from app.core.database import get_db
from app.core.deps import get_current_active_user, require_roles
from app.models.user import User
from app.models.project import Project, ProjectMember, ProjectInvitation, Repository, ProjectIssue
from app.schemas.entities import ProjectCreate, ProjectOut, InvitationCreate, InvitationOut
from app.services.notify import audit, create_notification

router = APIRouter()


def slugify(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", name.lower()).strip("-")
    return s or "project"


def _project_out(p: Project) -> ProjectOut:
    return ProjectOut.model_validate(p)


def _can_view_project(project: Project, user: Optional[User]) -> bool:
    if project.visibility == "public":
        return True
    if not user:
        return False
    if project.owner_id == user.id:
        return True
    if any(r in user.role_names() for r in ["SUPER_ADMIN", "ADMIN"]):
        return True
    member_ids = {m.user_id for m in project.members}
    return user.id in member_ids


def _is_project_owner_or_admin(project: Project, user: User) -> bool:
    if project.owner_id == user.id:
        return True
    if any(r in user.role_names() for r in ["SUPER_ADMIN", "ADMIN"]):
        return True
    # maintainers also allowed for some actions
    for m in project.members:
        if m.user_id == user.id and m.role in ["owner", "maintainer"]:
            return True
    return False


@router.post("/", response_model=ProjectOut)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    base = slugify(payload.name)
    slug = base
    i = 1
    while db.query(Project).filter(Project.slug == slug).first():
        i += 1
        slug = f"{base}-{i}"
    p = Project(**payload.model_dump(), slug=slug, owner_id=current_user.id)
    db.add(p)
    db.flush()
    db.add(ProjectMember(project_id=p.id, user_id=current_user.id, role="owner"))
    audit(db, actor_id=current_user.id, action="project.created", resource_type="project", resource_id=p.id)
    db.commit()
    db.refresh(p)
    return _project_out(p)


@router.get("/", response_model=List[ProjectOut])
def list_projects(q: Optional[str] = None, mine: bool = False, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    query = db.query(Project).filter(Project.is_deleted == False)  # noqa: E712
    if mine:
        # projects owned or member of
        query = query.join(ProjectMember, ProjectMember.project_id == Project.id).filter(ProjectMember.user_id == current_user.id)
    else:
        # show public + projects user can see
        if not any(r in current_user.role_names() for r in ["SUPER_ADMIN", "ADMIN"]):
            # public or member
            from sqlalchemy import or_
            member_project_ids = db.query(ProjectMember.project_id).filter(ProjectMember.user_id == current_user.id)
            query = query.filter(or_(Project.visibility == "public", Project.id.in_(member_project_ids), Project.owner_id == current_user.id))
    if q:
        like = f"%{q}%"
        query = query.filter((Project.name.ilike(like)) | (Project.description.ilike(like)))
    projects = query.order_by(Project.created_at.desc()).limit(200).all()
    return [_project_out(p) for p in projects]


@router.get("/public", response_model=List[ProjectOut])
def list_public_projects(q: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(Project).filter(Project.is_deleted == False, Project.visibility == "public")  # noqa: E712
    if q:
        like = f"%{q}%"
        query = query.filter((Project.name.ilike(like)) | (Project.description.ilike(like)))
    return [_project_out(p) for p in query.order_by(Project.created_at.desc()).limit(100).all()]


# Invitations (must be before /{project_id})
@router.get("/invitations/my", response_model=List[InvitationOut])
def my_invitations(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    invs = db.query(ProjectInvitation).filter(ProjectInvitation.invited_user_id == current_user.id).order_by(ProjectInvitation.created_at.desc()).all()
    return [InvitationOut.model_validate(i) for i in invs]


@router.post("/invitations/{invitation_id}/accept")
def accept_invitation(invitation_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    inv = db.query(ProjectInvitation).filter(ProjectInvitation.id == invitation_id, ProjectInvitation.invited_user_id == current_user.id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if inv.status != "pending":
        raise HTTPException(status_code=400, detail="Invitation is not pending")
    inv.status = "accepted"
    inv.responded_at = datetime.now(timezone.utc)
    # add member
    existing = db.query(ProjectMember).filter(ProjectMember.project_id == inv.project_id, ProjectMember.user_id == current_user.id).first()
    if not existing:
        db.add(ProjectMember(project_id=inv.project_id, user_id=current_user.id, role=inv.role))
    create_notification(db, user_id=inv.invited_by, type="invitation",
                        title="Invitation accepted",
                        message=f"{current_user.full_name} accepted your project invitation.",
                        link=f"/dashboard/projects")
    audit(db, actor_id=current_user.id, action="project.invitation_accepted", resource_type="project_invitation", resource_id=inv.id)
    db.commit()
    return {"message": "Invitation accepted"}


@router.post("/invitations/{invitation_id}/decline")
def decline_invitation(invitation_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    inv = db.query(ProjectInvitation).filter(ProjectInvitation.id == invitation_id, ProjectInvitation.invited_user_id == current_user.id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if inv.status != "pending":
        raise HTTPException(status_code=400, detail="Invitation is not pending")
    inv.status = "declined"
    inv.responded_at = datetime.now(timezone.utc)
    create_notification(db, user_id=inv.invited_by, type="invitation",
                        title="Invitation declined",
                        message=f"{current_user.full_name} declined your project invitation.",
                        link=f"/dashboard/projects")
    db.commit()
    return {"message": "Invitation declined"}


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id, Project.is_deleted == False).first()  # noqa: E712
    if not p or not _can_view_project(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found")
    return _project_out(p)


@router.get("/slug/{slug}", response_model=ProjectOut)
def get_project_by_slug(slug: str, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.slug == slug, Project.is_deleted == False, Project.visibility == "public").first()  # noqa: E712
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    return _project_out(p)


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(project_id: str, payload: ProjectCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _is_project_owner_or_admin(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found or not allowed")
    for k, v in payload.model_dump().items():
        setattr(p, k, v)
    audit(db, actor_id=current_user.id, action="project.updated", resource_type="project", resource_id=p.id)
    db.commit()
    db.refresh(p)
    return _project_out(p)


@router.post("/{project_id}/invitations", response_model=InvitationOut)
def invite_member(project_id: str, payload: InvitationCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _is_project_owner_or_admin(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found or not allowed")
    target = db.query(User).filter(User.id == payload.invited_user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    existing_member = db.query(ProjectMember).filter(ProjectMember.project_id == project_id, ProjectMember.user_id == target.id).first()
    if existing_member:
        raise HTTPException(status_code=400, detail="User is already a project member")
    existing_inv = db.query(ProjectInvitation).filter(ProjectInvitation.project_id == project_id, ProjectInvitation.invited_user_id == target.id, ProjectInvitation.status == "pending").first()
    if existing_inv:
        raise HTTPException(status_code=400, detail="Invitation already pending")
    inv = ProjectInvitation(project_id=project_id, invited_user_id=target.id, invited_by=current_user.id, role=payload.role, message=payload.message)
    db.add(inv)
    create_notification(db, user_id=target.id, type="invitation", title="Project invitation",
                        message=f"You were invited to join project '{p.name}'.",
                        link=f"/dashboard/invitations")
    audit(db, actor_id=current_user.id, action="project.invited_member", resource_type="project_invitation", resource_id=inv.id)
    db.commit()
    db.refresh(inv)
    return InvitationOut.model_validate(inv)


@router.get("/{project_id}/members")
def list_project_members(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _can_view_project(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found")
    members = db.query(ProjectMember).filter(ProjectMember.project_id == project_id).all()
    out = []
    for m in members:
        u = db.query(User).filter(User.id == m.user_id).first()
        out.append({"id": m.id, "user_id": m.user_id, "role": m.role, "name": u.full_name if u else "Unknown", "email": u.email if u else None})
    return out


@router.get("/{project_id}/issues")
def list_issues(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _can_view_project(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found")
    issues = db.query(ProjectIssue).filter(ProjectIssue.project_id == project_id).order_by(ProjectIssue.created_at.desc()).all()
    return [{"id": i.id, "title": i.title, "description": i.description, "status": i.status, "priority": i.priority, "created_by": i.created_by, "assigned_to": i.assigned_to, "created_at": i.created_at} for i in issues]


@router.post("/{project_id}/issues")
def create_issue(project_id: str, title: str, description: Optional[str] = None, priority: str = "medium", db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _can_view_project(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found")
    issue = ProjectIssue(project_id=project_id, title=title, description=description, priority=priority, created_by=current_user.id)
    db.add(issue)
    audit(db, actor_id=current_user.id, action="project.issue_created", resource_type="project_issue", resource_id=issue.id)
    db.commit()
    db.refresh(issue)
    return {"id": issue.id, "title": issue.title, "status": issue.status}


@router.post("/{project_id}/repositories")
def add_repository(project_id: str, name: str, repo_url: str, description: Optional[str] = None, is_private: bool = False, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _is_project_owner_or_admin(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found or not allowed")
    repo = Repository(project_id=project_id, name=name, repo_url=repo_url, description=description, is_private=is_private, provider="github" if "github.com" in repo_url else "external")
    db.add(repo)
    audit(db, actor_id=current_user.id, action="project.repo_linked", resource_type="repository", resource_id=repo.id)
    db.commit()
    db.refresh(repo)
    return {"id": repo.id, "name": repo.name, "repo_url": repo.repo_url, "provider": repo.provider}


@router.get("/{project_id}/repositories")
def list_repositories(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _can_view_project(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found")
    repos = db.query(Repository).filter(Repository.project_id == project_id).all()
    return [{"id": r.id, "name": r.name, "provider": r.provider, "repo_url": r.repo_url, "description": r.description, "is_private": r.is_private} for r in repos]


@router.delete("/{project_id}")
def delete_project(project_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p or not _is_project_owner_or_admin(p, current_user):
        raise HTTPException(status_code=404, detail="Project not found or not allowed")
    p.is_deleted = True
    p.status = "archived"
    audit(db, actor_id=current_user.id, action="project.deleted", resource_type="project", resource_id=p.id)
    db.commit()
    return {"message": "Project archived"}
