from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class ProfileBase(BaseModel):
    bio: Optional[str] = None
    headline: Optional[str] = None
    skills: Optional[str] = None
    interests: Optional[str] = None
    location: Optional[str] = None
    website: Optional[str] = None
    github_username: Optional[str] = None
    linkedin_url: Optional[str] = None


class ProfileUpdate(ProfileBase):
    full_name: Optional[str] = None
    avatar_url: Optional[str] = None


class ProfileOut(ProfileBase):
    id: str
    user_id: str

    class Config:
        from_attributes = True


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    phone_number: Optional[str] = None
    department: Optional[str] = None
    is_active: bool
    is_verified: bool
    is_approved: bool
    avatar_url: Optional[str] = None
    roles: List[str] = []
    created_at: datetime
    last_login_at: Optional[datetime] = None
    profile: Optional[ProfileOut] = None

    class Config:
        from_attributes = True


class UserAdminUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone_number: Optional[str] = None
    department: Optional[str] = None
    is_active: Optional[bool] = None
    is_approved: Optional[bool] = None
    is_verified: Optional[bool] = None
    roles: Optional[List[str]] = None


class RoleOut(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    is_system: bool
    permissions: List[str] = []

    class Config:
        from_attributes = True


class RoleCreate(BaseModel):
    name: str
    description: Optional[str] = None
    permissions: List[str] = []


class PermissionOut(BaseModel):
    id: str
    code: str
    description: Optional[str] = None

    class Config:
        from_attributes = True
