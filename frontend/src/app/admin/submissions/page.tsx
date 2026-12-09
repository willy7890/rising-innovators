"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import type {
  SubmissionCenterItem,
  SubmissionCenterResponse,
  SubmissionDetail,
  SubmissionStats,
} from "@/lib/types";
import { submissionStatusMeta } from "@/lib/submissionStatus";
import { SubmissionStatusBadge } from "@/components/submissions/StatusBadge";
import { AttachmentGallery } from "@/components/submissions/AttachmentGallery";
import { Avatar } from "@/components/ui/Avatar";
import {
  CheckCircle2,
  ChevronLeft,
  Clock,
  FileText,
  Image as ImageIcon,
  Inbox,
  Loader2,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Users,
  XCircle,
} from "lucide-react";

const STAFF_ROLES = ["ADMIN", "SUPER_ADMIN", "REVIEWER", "COORDINATOR"];

type FilterKey =
  | "all"
  | "new"
  | "pending"
  | "under_review"
  | "accepted"
  | "resubmission"
  | "rejected";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "new", label: "New" },
  { key: "pending", label: "Pending Review" },
  { key: "under_review", label: "Under Review" },
  { key: "accepted", label: "Accepted" },
  { key: "resubmission", label: "Resubmission" },
  { key: "rejected", label: "Rejected" },
];

const DECISIONS: { value: string; label: string }[] = [
  { value: "under_review", label: "Under Review" },
  { value: "accepted", label: "Accepted" },
  { value: "resubmission_required", label: "Resubmission Required" },
  { value: "rejected", label: "Rejected" },
  { value: "submitted", label: "Reopen (back to queue)" },
];

const EMPTY_STATS: SubmissionStats = {
  total: 0,
  new: 0,
  pending: 0,
  under_review: 0,
  reviewed: 0,
  accepted: 0,
  resubmission_requested: 0,
  rejected: 0,
};

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: any;
  tone: string;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
        <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}>
          <Icon size={16} />
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{value}</p>
    </div>
  );
}

export default function AdminSubmissionsPage() {
  const { user, loading: authLoading } = useAuth();
  const roles = user?.roles || [];
  const isStaff = roles.some((r) => STAFF_ROLES.includes(r));

  const [status, setStatus] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [data, setData] = useState<SubmissionCenterResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [decision, setDecision] = useState("under_review");
  const [feedback, setFeedback] = useState("");
  const [score, setScore] = useState("");
  const [saving, setSaving] = useState(false);
  const [reviewMsg, setReviewMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const initialisedOpen = useRef(false);

  const stats = data?.stats || EMPTY_STATS;
  const items = data?.items || [];

  const loadCenter = useCallback(async () => {
    if (!isStaff) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        status,
        sort,
      });
      if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim());
      const res = await apiFetch<SubmissionCenterResponse>(
        `/assignments/submissions/center?${params.toString()}`
      );
      setData(res);
    } catch (e: any) {
      setError(e?.message || "Unable to load submissions");
    } finally {
      setLoading(false);
    }
  }, [isStaff, status, sort, debouncedSearch]);

  const loadDetail = useCallback(
    async (id: string, opts: { keepUrl?: boolean } = {}) => {
      setSelectedId(id);
      setDetailLoading(true);
      setDetailError(null);
      setReviewMsg(null);
      try {
        const res = await apiFetch<SubmissionDetail>(`/assignments/submissions/${id}`);
        setDetail(res);
        setDecision(res.status === "submitted" || res.status === "draft" ? "under_review" : res.status);
        setFeedback(res.latest_review?.feedback || "");
        setScore(res.latest_review?.score != null ? String(res.latest_review.score) : "");
        if (!opts.keepUrl && typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.set("open", id);
          window.history.replaceState(null, "", url.toString());
        }
      } catch (e: any) {
        setDetail(null);
        setDetailError(e?.message || "Unable to load this submission");
      } finally {
        setDetailLoading(false);
      }
    },
    []
  );

  // Debounce search input.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Reload the queue whenever filters/search/sort change.
  useEffect(() => {
    loadCenter();
  }, [loadCenter]);

  // Deep link support: /admin/submissions?open=<id>
  useEffect(() => {
    if (!isStaff || initialisedOpen.current) return;
    initialisedOpen.current = true;
    const openId = new URLSearchParams(window.location.search).get("open");
    if (openId) loadDetail(openId, { keepUrl: true });
  }, [isStaff, loadDetail]);

  const totalFiles = useMemo(
    () => items.reduce((sum, item) => sum + (item.files?.length || 0), 0),
    [items]
  );

  const submitReview = async () => {
    if (!detail) return;
    setReviewMsg(null);
    if (
      (decision === "resubmission_required" || decision === "rejected") &&
      !feedback.trim()
    ) {
      setReviewMsg({
        type: "err",
        text: "Feedback is required when requesting a resubmission or rejecting a submission.",
      });
      return;
    }
    setSaving(true);
    try {
      const updated = await apiFetch<SubmissionDetail>(
        `/assignments/submissions/${detail.id}/review`,
        {
          method: "POST",
          body: JSON.stringify({
            status: decision,
            feedback: feedback.trim() || null,
            score: score.trim() ? Number(score) : null,
          }),
        }
      );
      setDetail(updated);
      setReviewMsg({ type: "ok", text: "Review saved. The member has been notified." });
      loadCenter();
    } catch (e: any) {
      setReviewMsg({ type: "err", text: e?.message || "Unable to save review" });
    } finally {
      setSaving(false);
    }
  };

  const clearSelection = () => {
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setReviewMsg(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("open");
      window.history.replaceState(null, "", url.toString());
    }
  };

  if (authLoading) {
    return (
      <DashboardShell title="Assignment Submissions">
        <div className="flex items-center gap-2 text-muted">
          <Loader2 size={18} className="animate-spin" /> Loading…
        </div>
      </DashboardShell>
    );
  }

  if (!isStaff) {
    return (
      <DashboardShell title="Assignment Submissions">
        <div className="card-pad mx-auto max-w-lg text-center">
          <ShieldAlert className="mx-auto mb-3 text-red-500" size={40} />
          <h2 className="text-lg font-semibold text-ink">Access restricted</h2>
          <p className="mt-1 text-sm text-muted">
            The submission review center is only available to administrators and reviewers.
          </p>
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell title="Assignment Submissions">
      <div className="space-y-4">
        {/* Summary statistics */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard label="Total" value={stats.total} icon={Inbox} tone="bg-primary-light text-primary" />
          <StatCard label="Pending" value={stats.pending} icon={Clock} tone="bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" />
          <StatCard label="Reviewed" value={stats.reviewed} icon={Users} tone="bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300" />
          <StatCard label="Accepted" value={stats.accepted} icon={CheckCircle2} tone="bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-300" />
          <StatCard label="Resubmissions" value={stats.resubmission_requested} icon={RotateCcw} tone="bg-yellow-50 text-yellow-700 dark:bg-yellow-500/15 dark:text-yellow-300" />
        </div>

        {/* Filters + search */}
        <div className="card p-3 sm:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => {
                const active = status === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setStatus(f.key)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-primary text-white"
                        : "bg-black/5 text-muted hover:bg-black/10 hover:text-ink dark:bg-white/10 dark:hover:bg-white/15"
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, email or assignment…"
                  className="input w-full pl-9 sm:w-72"
                  aria-label="Search submissions"
                />
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as "newest" | "oldest")}
                  className="input w-full sm:w-auto"
                  aria-label="Sort submissions"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
                <button
                  type="button"
                  onClick={loadCenter}
                  className="btn-secondary shrink-0"
                  title="Refresh"
                  aria-label="Refresh submissions"
                >
                  <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,430px)_minmax(0,1fr)]">
          {/* Queue list */}
          <section className={`${selectedId ? "hidden lg:block" : "block"} space-y-3`}>
            <div className="flex items-center justify-between px-1">
              <p className="text-sm text-muted">
                <span className="font-semibold text-ink">{data?.total ?? 0}</span> submission
                {(data?.total ?? 0) === 1 ? "" : "s"}
                {totalFiles > 0 && <span className="hidden sm:inline"> · {totalFiles} attachments</span>}
              </p>
            </div>

            {loading && !data ? (
              <div className="card p-6 text-center text-muted">
                <Loader2 className="mx-auto mb-2 animate-spin" size={20} /> Loading submissions…
              </div>
            ) : items.length === 0 ? (
              <div className="card p-8 text-center">
                <Inbox className="mx-auto mb-3 text-muted" size={36} />
                <p className="font-medium text-ink">No submissions found</p>
                <p className="mt-1 text-sm text-muted">
                  {search || status !== "all"
                    ? "Try a different filter or search term."
                    : "Member submissions will appear here once they start submitting work."}
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {items.map((item) => (
                  <SubmissionListItem
                    key={item.id}
                    item={item}
                    active={item.id === selectedId}
                    onSelect={() => loadDetail(item.id)}
                  />
                ))}
              </ul>
            )}
          </section>

          {/* Detail / review panel */}
          <section className={`${selectedId ? "block" : "hidden lg:block"}`}>
            {!selectedId ? (
              <div className="card flex h-full min-h-[340px] flex-col items-center justify-center p-8 text-center">
                <FileText className="mb-3 text-muted" size={40} />
                <p className="font-medium text-ink">Select a submission</p>
                <p className="mt-1 max-w-sm text-sm text-muted">
                  Open a submission from the queue to view the member&apos;s work, preview images and
                  documents, and record a review.
                </p>
              </div>
            ) : detailLoading ? (
              <div className="card flex min-h-[340px] items-center justify-center p-8 text-muted">
                <Loader2 className="mr-2 animate-spin" size={20} /> Loading submission…
              </div>
            ) : detailError || !detail ? (
              <div className="card p-8 text-center">
                <XCircle className="mx-auto mb-3 text-red-500" size={36} />
                <p className="font-medium text-ink">Could not open submission</p>
                <p className="mt-1 text-sm text-muted">{detailError || "Submission unavailable"}</p>
                <button onClick={clearSelection} className="btn-secondary mt-4 lg:hidden">
                  Back to list
                </button>
              </div>
            ) : (
              <SubmissionDetailPanel
                detail={detail}
                onBack={clearSelection}
                decision={decision}
                setDecision={setDecision}
                feedback={feedback}
                setFeedback={setFeedback}
                score={score}
                setScore={setScore}
                saving={saving}
                reviewMsg={reviewMsg}
                onSubmitReview={submitReview}
              />
            )}
          </section>
        </div>
      </div>
    </DashboardShell>
  );
}

function SubmissionListItem({
  item,
  active,
  onSelect,
}: {
  item: SubmissionCenterItem;
  active: boolean;
  onSelect: () => void;
}) {
  const imageCount = item.files.filter((f) => f.is_image).length;
  const fileCount = item.files.length;

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={`w-full rounded-xl border bg-surface p-3 text-left transition-colors ${
          active
            ? "border-primary ring-2 ring-primary/20"
            : "border-border hover:border-primary/40 hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
        }`}
        aria-current={active ? "true" : undefined}
      >
        <div className="flex items-start gap-3">
          <Avatar name={item.user.full_name} src={item.user.avatar_url} size={38} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{item.user.full_name}</p>
                <p className="truncate text-xs text-muted">{item.user.email}</p>
              </div>
              <SubmissionStatusBadge status={item.status} className="shrink-0" />
            </div>
            <p className="mt-1.5 truncate text-sm text-ink/90">{item.assignment.title}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">
                <Clock size={12} />
                {formatDate(item.submitted_at || item.created_at)}
              </span>
              <span className="inline-flex items-center gap-1">
                <Paperclip size={12} />
                {fileCount} file{fileCount === 1 ? "" : "s"}
              </span>
              {imageCount > 0 && (
                <span className="inline-flex items-center gap-1 text-primary">
                  <ImageIcon size={12} />
                  {imageCount} image{imageCount === 1 ? "" : "s"}
                </span>
              )}
              <span>v{item.version}</span>
            </div>
          </div>
        </div>
      </button>
    </li>
  );
}

function SubmissionDetailPanel({
  detail,
  onBack,
  decision,
  setDecision,
  feedback,
  setFeedback,
  score,
  setScore,
  saving,
  reviewMsg,
  onSubmitReview,
}: {
  detail: SubmissionDetail;
  onBack: () => void;
  decision: string;
  setDecision: (v: string) => void;
  feedback: string;
  setFeedback: (v: string) => void;
  score: string;
  setScore: (v: string) => void;
  saving: boolean;
  reviewMsg: { type: "ok" | "err"; text: string } | null;
  onSubmitReview: () => void;
}) {
  const meta = submissionStatusMeta(detail.status);
  const feedbackRequired = decision === "resubmission_required" || decision === "rejected";

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        {/* Header */}
        <div className="border-b border-border bg-gradient-to-r from-primary/5 to-transparent p-4 sm:p-5">
          <button
            type="button"
            onClick={onBack}
            className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink lg:hidden"
          >
            <ChevronLeft size={14} /> Back to queue
          </button>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <Avatar name={detail.user.full_name} src={detail.user.avatar_url} size={48} />
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold text-ink">{detail.user.full_name}</h2>
                <p className="truncate text-sm text-muted">{detail.user.email}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">v{detail.version}</span>
                  <span>Submitted {formatDate(detail.submitted_at || detail.created_at)}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <SubmissionStatusBadge status={detail.status} />
              <span className="text-[11px] text-muted">{meta.description}</span>
            </div>
          </div>
        </div>

        <div className="space-y-5 p-4 sm:p-5">
          {/* Assignment */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Assignment</p>
            <h3 className="mt-1 text-base font-semibold text-ink">{detail.assignment.title}</h3>
            {detail.assignment.due_date && (
              <p className="mt-0.5 text-xs text-muted">Due {formatDate(detail.assignment.due_date)}</p>
            )}
            {detail.assignment.description && (
              <p className="mt-2 whitespace-pre-line text-sm text-ink/80">{detail.assignment.description}</p>
            )}
            {detail.assignment.instructions && (
              <div className="mt-3 rounded-lg border border-border bg-black/[0.02] p-3 dark:bg-white/[0.03]">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Instructions</p>
                <p className="mt-1 whitespace-pre-line text-sm text-ink/80">{detail.assignment.instructions}</p>
              </div>
            )}
          </div>

          {/* Written answer */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Written answer</p>
            {detail.description?.trim() ? (
              <p className="mt-1 whitespace-pre-line rounded-lg border border-border bg-surface p-3 text-sm text-ink/90">
                {detail.description}
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted">No written answer provided.</p>
            )}
            {detail.github_url && (
              <a
                href={detail.github_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block break-all text-sm text-primary hover:underline"
              >
                {detail.github_url}
              </a>
            )}
          </div>

          {/* Attachments */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                Attachments ({detail.files.length})
              </p>
              {detail.files.length > 0 && (
                <p className="text-[11px] text-muted">Click an image to view full size</p>
              )}
            </div>
            <AttachmentGallery files={detail.files} emptyLabel="No files were attached to this submission." />
          </div>

          {/* Review history */}
          {detail.reviews.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Review history</p>
              <ul className="mt-2 space-y-2">
                {detail.reviews.map((r) => (
                  <li key={r.id} className="rounded-lg border border-border bg-surface p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Avatar name={r.reviewer_name} src={r.reviewer_avatar_url} size={24} />
                        <span className="text-sm font-medium text-ink">{r.reviewer_name || "Reviewer"}</span>
                      </div>
                      <SubmissionStatusBadge status={r.status} />
                    </div>
                    {r.feedback && <p className="mt-2 whitespace-pre-line text-sm text-ink/80">{r.feedback}</p>}
                    <div className="mt-1 flex items-center gap-3 text-[11px] text-muted">
                      <span>{formatDate(r.created_at)}</span>
                      {r.score != null && <span>Score: {r.score}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {detail.history.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted hover:text-ink">
                Status timeline ({detail.history.length})
              </summary>
              <ol className="mt-2 space-y-2 border-l border-border pl-3">
                {detail.history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className={`absolute -left-[17px] top-1.5 h-2 w-2 rounded-full ${submissionStatusMeta(h.status).dotClass}`} />
                    <p className="text-xs font-medium text-ink">{submissionStatusMeta(h.status).label}</p>
                    <p className="text-[11px] text-muted">
                      {formatDate(h.created_at)}
                      {h.changed_by_name ? ` · ${h.changed_by_name}` : ""}
                    </p>
                    {h.note && <p className="mt-0.5 whitespace-pre-line text-xs text-ink/70">{h.note}</p>}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      </div>

      {/* Review form */}
      {detail.can_review && (
        <div className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <CheckCircle2 size={18} className="text-primary" />
            <h3 className="text-sm font-semibold text-ink">Review decision</h3>
          </div>

          {reviewMsg && (
            <div
              className={`mb-3 rounded-lg px-3 py-2 text-sm ${
                reviewMsg.type === "ok"
                  ? "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300"
                  : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
              }`}
            >
              {reviewMsg.text}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="review-decision">
                Status
              </label>
              <select
                id="review-decision"
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
                className="input"
              >
                {DECISIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="review-score">
                Score <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="review-score"
                type="number"
                min={0}
                max={detail.assignment.max_score || 100}
                value={score}
                onChange={(e) => setScore(e.target.value)}
                placeholder={`0 – ${detail.assignment.max_score || 100}`}
                className="input"
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="label" htmlFor="review-feedback">
              Feedback {feedbackRequired && <span className="text-red-500">*</span>}
            </label>
            <textarea
              id="review-feedback"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              rows={4}
              placeholder={
                feedbackRequired
                  ? "Explain what the member needs to change (required)."
                  : "Share constructive feedback with the member (optional)."
              }
              className="input resize-y"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted">The member will be notified when you save this review.</p>
            <button type="button" onClick={onSubmitReview} disabled={saving} className="btn-primary">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              Save review
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
