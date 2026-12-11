export type Profile = {
  id: string;
  user_id: string;
  bio?: string | null;
  headline?: string | null;
  skills?: string | null;
  interests?: string | null;
  location?: string | null;
  website?: string | null;
  github_username?: string | null;
  linkedin_url?: string | null;
};

export type User = {
  id: string;
  email: string;
  full_name: string;
  phone_number?: string | null;
  department?: string | null;
  is_active: boolean;
  is_verified: boolean;
  is_approved: boolean;
  avatar_url?: string | null;
  roles: string[];
  created_at: string;
  last_login_at?: string | null;
  profile?: Profile | null;
};

export type Session = {
  id: string;
  title: string;
  description?: string | null;
  session_type: string;
  attendance_mode?: string; // "online" (QR/code only, no GPS) | "physical" (GPS geofence)
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  radius_meters: number;
  start_time: string;
  end_time: string;
  is_open: boolean;
  qr_token?: string | null;
  qr_expires_at?: string | null;
  attendance_code?: string | null;
  attendance_code_expires_at?: string | null;
  created_by: string;
  created_at: string;
};

export type MemberInvitation = {
  id: string;
  full_name: string;
  email: string;
  phone_number?: string | null;
  department?: string | null;
  role_name: string;
  status: string;
  expires_at: string;
  created_at: string;
  accepted_at?: string | null;
  invite_link?: string | null;
};

export type AssignmentFile = {
  id: string;
  file_name: string;
  file_type?: string | null;
  file_size?: number | null;
  is_image: boolean;
  url: string;
};

export type Assignment = {
  id: string;
  title: string;
  description?: string | null;
  instructions?: string | null;
  category?: string | null;
  attachment_url?: string | null;
  due_date?: string | null;
  max_score: number;
  priority: string;
  status: string;
  target_type: string;
  target_id?: string | null;
  created_by: string;
  created_at: string;
  updated_at?: string | null;
  submission_count?: number;
  attachment_count?: number;
  review_count?: number;
  files?: AssignmentFile[];
};

export type AssignmentListResponse = {
  items: Assignment[];
  total: number;
  page: number;
  page_size: number;
  counts_by_status: Record<string, number>;
};

export type AssignmentHistoryItem = {
  id: string;
  assignment_id: string;
  actor_id?: string | null;
  actor_name?: string | null;
  action: string;
  changed_fields?: string | null;
  summary?: string | null;
  created_at: string;
};

export type AssignmentImpact = {
  assignment_id: string;
  title: string;
  status: string;
  submission_count: number;
  attachment_count: number;
  review_count: number;
  can_permanent_delete: boolean;
  reason: string;
};

export type UserListResponse = {
  items: User[];
  total: number;
  page: number;
  page_size: number;
};

export type UserActivity = {
  user: User;
  counts: Record<string, number>;
  recent_admin_actions: { id: string; action: string; resource_type: string; resource_id?: string | null; created_at: string }[];
};

export type Submission = {
  id: string;
  assignment_id: string;
  user_id: string;
  version: number;
  status: string;
  description?: string | null;
  github_url?: string | null;
  submitted_at?: string | null;
  created_at: string;
};

export type SubmissionStatus =
  | "draft"
  | "submitted"
  | "under_review"
  | "accepted"
  | "resubmission_required"
  | "rejected";

export type SubmissionFile = {
  id: string;
  file_name: string;
  file_type?: string | null;
  file_size?: number | null;
  is_image: boolean;
  content_url: string;
  download_url: string;
};

export type SubmissionUser = {
  id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  roles: string[];
};

export type SubmissionAssignment = {
  id: string;
  title: string;
  description?: string | null;
  instructions?: string | null;
  due_date?: string | null;
  max_score: number;
  status: string;
};

export type SubmissionReviewItem = {
  id: string;
  status: string;
  score?: number | null;
  feedback?: string | null;
  created_at: string;
  reviewer_id: string;
  reviewer_name?: string | null;
  reviewer_avatar_url?: string | null;
};

export type SubmissionHistoryItem = {
  id: string;
  status: string;
  note?: string | null;
  changed_by?: string | null;
  changed_by_name?: string | null;
  created_at: string;
};

export type SubmissionCenterItem = {
  id: string;
  assignment_id: string;
  version: number;
  status: string;
  description?: string | null;
  github_url?: string | null;
  submitted_at?: string | null;
  created_at: string;
  user: SubmissionUser;
  assignment: SubmissionAssignment;
  files: SubmissionFile[];
  latest_review?: SubmissionReviewItem | null;
};

export type SubmissionDetail = SubmissionCenterItem & {
  reviews: SubmissionReviewItem[];
  history: SubmissionHistoryItem[];
  can_review: boolean;
  is_owner: boolean;
};

export type SubmissionStats = {
  total: number;
  new: number;
  pending: number;
  under_review: number;
  reviewed: number;
  accepted: number;
  resubmission_requested: number;
  rejected: number;
};

export type SubmissionCenterResponse = {
  items: SubmissionCenterItem[];
  stats: SubmissionStats;
  total: number;
};

export type MySubmission = {
  id: string;
  assignment_id: string;
  assignment_title?: string | null;
  version: number;
  status: string;
  description?: string | null;
  github_url?: string | null;
  submitted_at?: string | null;
  created_at: string;
  files: SubmissionFile[];
  latest_review?: SubmissionReviewItem | null;
  can_resubmit: boolean;
};

export type Project = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  logo_url?: string | null;
  category?: string | null;
  tech_stack?: string | null;
  visibility: string;
  status: string;
  documentation?: string | null;
  github_repo_url?: string | null;
  owner_id: string;
  created_at: string;
};

export type Question = {
  id: string;
  title: string;
  body: string;
  tags?: string | null;
  category: string;
  author_id: string;
  accepted_answer_id?: string | null;
  views_count: number;
  created_at: string;
};

export type Answer = {
  id: string;
  question_id: string;
  body: string;
  author_id: string;
  is_accepted: boolean;
  created_at: string;
};

export type ConversationMember = { user_id: string; full_name?: string | null; avatar_url?: string | null; is_admin: boolean; is_online?: boolean };
export type Conversation = {
  id: string; type: string; title?: string | null; reference_id?: string | null; created_by: string; created_at: string;
  group_avatar_url?: string | null; description?: string | null; members?: ConversationMember[]; unread_count?: number; is_muted?: boolean; archived?: boolean; is_favorite?: boolean; pinned?: boolean; is_admin?: boolean;
  last_message?: string | null; last_message_at?: string | null;
};

export type Attachment = { id: string; file_name: string; file_path: string; storage_backend?: string; storage_key?: string | null; file_type?: string | null; file_size?: number | null };
export type Message = {
  id: string; conversation_id: string; sender_id: string; content: string; message_type: string;
  reply_to_id?: string | null; is_edited: boolean; is_pinned?: boolean; is_deleted?: boolean; created_at: string; updated_at?: string | null;
  attachments?: Attachment[]; reactions?: { emoji: string; count: number }[];
};

export type Notification = {
  id?: string; type: string; title: string; message: string; link?: string | null; is_read: boolean; actor_id?: string | null; created_at: string;
  actor_name?: string | null; actor_avatar_url?: string | null; conversation_id?: string | null; source_message_id?: string | null;
};

export type UnreadSummary = {
  total_unread: number;
  conversations: { conversation_id: string; type?: string; title?: string | null; unread_count: number; last_message?: string | null; last_message_at?: string | null; sender_id?: string | null }[];
};
