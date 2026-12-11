from pydantic import BaseModel, Field, field_validator
from typing import Optional, List
from datetime import datetime


# Attendance
class SessionCreate(BaseModel):
    title: str
    description: Optional[str] = None
    session_type: str = "workshop"
    # "online" (QR/attendance-code only, no GPS) or "physical" (GPS geofence).
    # Defaults to "physical" so existing clients keep the legacy workflow.
    attendance_mode: str = "physical"
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    radius_meters: int = 100
    start_time: datetime
    end_time: datetime
    attendance_code: Optional[str] = None


class SessionOut(BaseModel):
    id: str
    title: str
    description: Optional[str] = None
    session_type: str
    attendance_mode: str = "physical"
    location_name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    radius_meters: int
    start_time: datetime
    end_time: datetime
    is_open: bool
    qr_token: Optional[str] = None
    qr_expires_at: Optional[datetime] = None
    attendance_code: Optional[str] = None
    attendance_code_expires_at: Optional[datetime] = None
    created_by: str
    created_at: datetime

    class Config:
        from_attributes = True


class CheckInRequest(BaseModel):
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    accuracy: Optional[float] = None
    qr_token: Optional[str] = None
    attendance_code: Optional[str] = None


class AttendanceOut(BaseModel):
    id: str
    session_id: str
    user_id: str
    status: str
    check_in_method: str
    check_in_time: Optional[datetime] = None
    distance_meters: Optional[float] = None
    notes: Optional[str] = None

    class Config:
        from_attributes = True


# Assignments / Submissions
class CriteriaCreate(BaseModel):
    title: str
    description: Optional[str] = None
    max_points: int = 10
    weight: float = 1.0


ASSIGNMENT_STATUSES = {"draft", "published", "closed", "archived"}
ASSIGNMENT_PRIORITIES = {"low", "medium", "high"}
ASSIGNMENT_TARGET_TYPES = {"all", "group", "user"}


def _validate_assignment_enums(values: dict) -> dict:
    if values.get("status") is not None and values["status"] not in ASSIGNMENT_STATUSES:
        raise ValueError(f"status must be one of {sorted(ASSIGNMENT_STATUSES)}")
    if values.get("priority") is not None and values["priority"] not in ASSIGNMENT_PRIORITIES:
        raise ValueError(f"priority must be one of {sorted(ASSIGNMENT_PRIORITIES)}")
    if values.get("target_type") is not None and values["target_type"] not in ASSIGNMENT_TARGET_TYPES:
        raise ValueError(f"target_type must be one of {sorted(ASSIGNMENT_TARGET_TYPES)}")
    if values.get("max_score") is not None and values["max_score"] <= 0:
        raise ValueError("max_score must be greater than 0")
    if isinstance(values.get("title"), str) and not values["title"].strip():
        raise ValueError("title must not be empty")
    return values


class AssignmentCreate(BaseModel):
    title: str
    description: Optional[str] = None
    instructions: Optional[str] = None
    category: Optional[str] = None
    attachment_url: Optional[str] = None
    due_date: Optional[datetime] = None
    max_score: int = 100
    priority: str = "medium"
    status: str = "published"
    target_type: str = "all"
    target_id: Optional[str] = None
    criteria: List[CriteriaCreate] = []

    @field_validator("title", "status", "priority", "target_type", "max_score", mode="after")
    @classmethod
    def _check(cls, v, info):
        return _validate_assignment_enums({info.field_name: v})[info.field_name]


class AssignmentUpdate(BaseModel):
    """Partial update for an existing (possibly published) assignment.

    Only assignment fields are updatable here — submissions, their files,
    reviews/feedback and review criteria are intentionally NOT touched, so
    editing a published assignment can never delete student work or grades.
    """

    title: Optional[str] = None
    description: Optional[str] = None
    instructions: Optional[str] = None
    category: Optional[str] = None
    attachment_url: Optional[str] = None
    due_date: Optional[datetime] = None
    max_score: Optional[int] = None
    priority: Optional[str] = None
    status: Optional[str] = None
    target_type: Optional[str] = None
    target_id: Optional[str] = None
    # Set by the admin UI after warning about already-submitted work.
    acknowledge_impact: bool = False

    @field_validator("title", "status", "priority", "target_type", "max_score", mode="after")
    @classmethod
    def _check(cls, v, info):
        if v is None:
            return v
        return _validate_assignment_enums({info.field_name: v})[info.field_name]


class PermanentDeleteRequest(BaseModel):
    confirm_title: str


class AssignmentFileOut(BaseModel):
    id: str
    file_name: str
    file_type: Optional[str] = None
    file_size: Optional[int] = None
    is_image: bool = True
    url: str


class AssignmentOut(BaseModel):
    id: str
    title: str
    description: Optional[str] = None
    instructions: Optional[str] = None
    category: Optional[str] = None
    attachment_url: Optional[str] = None
    due_date: Optional[datetime] = None
    max_score: int
    priority: str
    status: str
    target_type: str
    target_id: Optional[str] = None
    created_by: str
    created_at: datetime
    updated_at: Optional[datetime] = None
    # Populated by admin listing/impact endpoints; 0 for plain member reads.
    submission_count: int = 0
    # Files attached to submissions of this assignment.
    attachment_count: int = 0
    # Reviews/feedback recorded against this assignment's submissions.
    review_count: int = 0
    # Admin assignment images (populated when requested)
    files: List[AssignmentFileOut] = []

    class Config:
        from_attributes = True


class AssignmentListOut(BaseModel):
    items: List[AssignmentOut]
    total: int
    page: int
    page_size: int
    counts_by_status: dict


class AssignmentHistoryOut(BaseModel):
    id: str
    assignment_id: str
    actor_id: Optional[str] = None
    actor_name: Optional[str] = None
    action: str
    changed_fields: Optional[str] = None
    summary: Optional[str] = None
    created_at: datetime


class SubmissionCreate(BaseModel):
    description: Optional[str] = None
    github_url: Optional[str] = None
    status: str = "draft"  # draft or submitted


class SubmissionOut(BaseModel):
    id: str
    assignment_id: str
    user_id: str
    version: int
    status: str
    description: Optional[str] = None
    github_url: Optional[str] = None
    submitted_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ReviewScoreIn(BaseModel):
    criteria_id: str
    score: float
    comment: Optional[str] = None


class ReviewCreate(BaseModel):
    status: str
    score: Optional[float] = None
    feedback: Optional[str] = None
    scores: List[ReviewScoreIn] = []


class ReviewOut(BaseModel):
    id: str
    submission_id: str
    reviewer_id: str
    status: str
    score: Optional[float] = None
    feedback: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


# ---------------------------------------------------------------------------
# Assignment submission & review center
# ---------------------------------------------------------------------------
class SubmissionFileOut(BaseModel):
    id: str
    file_name: str
    file_type: Optional[str] = None
    file_size: Optional[int] = None
    storage_backend: str = "local"
    storage_key: Optional[str] = None
    is_image: bool = False
    content_url: str
    download_url: str


class SubmissionUserOut(BaseModel):
    id: str
    full_name: str
    email: str
    avatar_url: Optional[str] = None
    roles: List[str] = []


class SubmissionAssignmentOut(BaseModel):
    id: str
    title: str
    description: Optional[str] = None
    instructions: Optional[str] = None
    due_date: Optional[datetime] = None
    max_score: int = 100
    status: str = "published"


class SubmissionReviewItem(BaseModel):
    id: str
    status: str
    score: Optional[float] = None
    feedback: Optional[str] = None
    created_at: datetime
    reviewer_id: str
    reviewer_name: Optional[str] = None
    reviewer_avatar_url: Optional[str] = None


class SubmissionHistoryItem(BaseModel):
    id: str
    status: str
    note: Optional[str] = None
    changed_by: Optional[str] = None
    changed_by_name: Optional[str] = None
    created_at: datetime


class SubmissionCenterItem(BaseModel):
    id: str
    assignment_id: str
    version: int
    status: str
    description: Optional[str] = None
    github_url: Optional[str] = None
    submitted_at: Optional[datetime] = None
    created_at: datetime
    user: SubmissionUserOut
    assignment: SubmissionAssignmentOut
    files: List[SubmissionFileOut] = []
    latest_review: Optional[SubmissionReviewItem] = None


class SubmissionDetailOut(SubmissionCenterItem):
    reviews: List[SubmissionReviewItem] = []
    history: List[SubmissionHistoryItem] = []
    can_review: bool = False
    is_owner: bool = False


class SubmissionStatsOut(BaseModel):
    total: int = 0
    new: int = 0
    pending: int = 0
    under_review: int = 0
    reviewed: int = 0
    accepted: int = 0
    resubmission_requested: int = 0
    rejected: int = 0


class SubmissionCenterOut(BaseModel):
    items: List[SubmissionCenterItem]
    stats: SubmissionStatsOut
    total: int


class MySubmissionItem(BaseModel):
    id: str
    assignment_id: str
    assignment_title: Optional[str] = None
    version: int
    status: str
    description: Optional[str] = None
    github_url: Optional[str] = None
    submitted_at: Optional[datetime] = None
    created_at: datetime
    files: List[SubmissionFileOut] = []
    latest_review: Optional[SubmissionReviewItem] = None
    can_resubmit: bool = False


class SubmissionSubmitIn(BaseModel):
    note: Optional[str] = None



# Projects
class ProjectCreate(BaseModel):
    name: str
    description: Optional[str] = None
    category: Optional[str] = None
    tech_stack: Optional[str] = None
    visibility: str = "public"
    status: str = "active"
    documentation: Optional[str] = None
    github_repo_url: Optional[str] = None


class ProjectOut(BaseModel):
    id: str
    name: str
    slug: str
    description: Optional[str] = None
    logo_url: Optional[str] = None
    category: Optional[str] = None
    tech_stack: Optional[str] = None
    visibility: str
    status: str
    documentation: Optional[str] = None
    github_repo_url: Optional[str] = None
    owner_id: str
    created_at: datetime

    class Config:
        from_attributes = True


class InvitationCreate(BaseModel):
    invited_user_id: str
    role: str = "developer"
    message: Optional[str] = None


class InvitationOut(BaseModel):
    id: str
    project_id: str
    invited_user_id: str
    invited_by: str
    role: str
    status: str
    message: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


# Community
class QuestionCreate(BaseModel):
    title: str
    body: str
    tags: Optional[str] = None
    category: str = "General Discussion"


class QuestionOut(BaseModel):
    id: str
    title: str
    body: str
    tags: Optional[str] = None
    category: str
    author_id: str
    accepted_answer_id: Optional[str] = None
    views_count: int
    created_at: datetime

    class Config:
        from_attributes = True


class AnswerCreate(BaseModel):
    body: str


class AnswerOut(BaseModel):
    id: str
    question_id: str
    body: str
    author_id: str
    is_accepted: bool
    created_at: datetime

    class Config:
        from_attributes = True


class DiscussionCreate(BaseModel):
    title: str
    content: str
    category: str = "General Discussion"


class DiscussionOut(BaseModel):
    id: str
    title: str
    content: str
    category: str
    author_id: str
    is_pinned: bool
    created_at: datetime

    class Config:
        from_attributes = True


# Messaging
class ConversationCreate(BaseModel):
    type: str = "direct"  # direct, project, assignment, general
    title: Optional[str] = None
    description: Optional[str] = None
    group_avatar_url: Optional[str] = None
    reference_id: Optional[str] = None
    member_ids: List[str] = []


class AttachmentOut(BaseModel):
    id: str
    file_name: str
    file_path: str
    storage_backend: str = "local"
    storage_key: Optional[str] = None
    file_type: Optional[str] = None
    file_size: Optional[int] = None

    class Config:
        from_attributes = True


class MessageCreate(BaseModel):
    content: str = ""
    message_type: str = "text"
    reply_to_id: Optional[str] = None
    attachment_ids: List[str] = []


class ReactionOut(BaseModel):
    emoji: str
    count: int = 0
    user_id: Optional[str] = None


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    sender_id: str
    content: str
    message_type: str
    reply_to_id: Optional[str] = None
    is_edited: bool = False
    is_pinned: bool = False
    is_deleted: bool = False
    created_at: datetime
    updated_at: Optional[datetime] = None
    attachments: List[AttachmentOut] = []
    reactions: List[ReactionOut] = []

    class Config:
        from_attributes = True


class MemberOut(BaseModel):
    user_id: str
    full_name: Optional[str] = None
    avatar_url: Optional[str] = None
    is_admin: bool = False
    is_online: bool = False


class ConversationOut(BaseModel):
    id: str
    type: str
    title: Optional[str] = None
    reference_id: Optional[str] = None
    created_by: str
    created_at: datetime
    group_avatar_url: Optional[str] = None
    description: Optional[str] = None
    members: List[MemberOut] = []
    unread_count: int = 0
    is_muted: bool = False
    archived: bool = False
    is_favorite: bool = False
    pinned: bool = False
    is_admin: bool = False
    last_message: Optional[str] = None
    last_message_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# Notifications
class NotificationOut(BaseModel):
    id: str
    type: str
    title: str
    message: str
    link: Optional[str] = None
    is_read: bool
    actor_id: Optional[str] = None
    actor_name: Optional[str] = None
    actor_avatar_url: Optional[str] = None
    conversation_id: Optional[str] = None
    source_message_id: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ConversationUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    group_avatar_url: Optional[str] = None


class MemberIdsRequest(BaseModel):
    user_ids: List[str] = []


class MessageEdit(BaseModel):
    content: str


class ReactionRequest(BaseModel):
    emoji: str


class ForwardRequest(BaseModel):
    conversation_id: str


class MemberSettingsRequest(BaseModel):
    is_muted: Optional[bool] = None
    archived: Optional[bool] = None
    is_favorite: Optional[bool] = None
    pinned: Optional[bool] = None
    mark_unread: Optional[bool] = None
    is_admin: Optional[bool] = None


class AnnouncementRequest(BaseModel):
    title: str
    message: str
    target: str = "all"  # all | role | users
    role: Optional[str] = None
    user_ids: List[str] = []
    link: Optional[str] = None


class NotificationPreferenceIn(BaseModel):
    popup_enabled: Optional[bool] = None
    sound_enabled: Optional[bool] = None
    show_previews: Optional[bool] = None
    categories: Optional[List[str]] = None
