"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch, fileUrl } from "@/lib/api";
import type { Assignment, MySubmission, SubmissionFile } from "@/lib/types";
import { normalizeSubmissionStatus } from "@/lib/submissionStatus";
import { SubmissionStatusBadge } from "@/components/submissions/StatusBadge";
import { AttachmentGallery } from "@/components/submissions/AttachmentGallery";
import { Avatar } from "@/components/ui/Avatar";
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Upload,
  X,
} from "lucide-react";

const ALLOWED_EXTENSIONS = [
  "png", "jpg", "jpeg", "webp", "gif",
  "pdf", "doc", "docx", "txt", "md", "csv",
  "ppt", "pptx", "xls", "xlsx", "zip",
];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const LOCKED = new Set(["submitted", "under_review", "accepted"]);
const RESUBMITTABLE = new Set(["resubmission_required", "rejected"]);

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

function validateFile(file: File): string | null {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return `“${file.name}” is not an allowed file type.`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return `“${file.name}” is larger than 10MB.`;
  }
  return null;
}

export default function AssignmentDetailPage() {
  const params = useParams<{ id: string }>();
  const assignmentId = params.id;

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [mySubs, setMySubs] = useState<MySubmission[]>([]);
  const [current, setCurrent] = useState<MySubmission | null>(null);
  const [description, setDescription] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [confirmation, setConfirmation] = useState<{ version: number } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const seededFor = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!assignmentId) return;
    setLoading(true);
    try {
      const [a, subs] = await Promise.all([
        apiFetch<Assignment>(`/assignments/${assignmentId}`),
        apiFetch<MySubmission[]>("/assignments/submissions/my"),
      ]);
      const mine = subs.filter((s) => s.assignment_id === assignmentId);
      setAssignment(a);
      setMySubs(mine);

      const draft = mine.find((s) => normalizeSubmissionStatus(s.status) === "draft") || null;
      setCurrent(draft);
      if (draft) {
        if (seededFor.current !== draft.id) {
          setDescription(draft.description || "");
          setGithubUrl(draft.github_url || "");
          seededFor.current = draft.id;
        }
      } else {
        seededFor.current = null;
      }
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "Unable to load assignment" });
    } finally {
      setLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    load();
  }, [load]);

  const ensureDraft = async (): Promise<MySubmission | null> => {
    if (current) return current;
    await apiFetch(`/assignments/${assignmentId}/submissions`, {
      method: "POST",
      body: JSON.stringify({
        description: description.trim() || null,
        github_url: githubUrl.trim() || null,
        status: "draft",
      }),
    });
    const subs = await apiFetch<MySubmission[]>("/assignments/submissions/my");
    const mine = subs.filter((s) => s.assignment_id === assignmentId);
    setMySubs(mine);
    const draft = mine.find((s) => normalizeSubmissionStatus(s.status) === "draft") || null;
    setCurrent(draft);
    if (draft) seededFor.current = draft.id;
    return draft;
  };

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setMsg(null);
    const accepted: File[] = [];
    const errors: string[] = [];
    Array.from(list).forEach((file) => {
      const err = validateFile(file);
      if (err) errors.push(err);
      else accepted.push(file);
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (errors.length) {
      setMsg({ type: "err", text: errors.join(" ") });
      if (!accepted.length) return;
    }
    if (!accepted.length) return;

    setUploading(true);
    try {
      const draft = await ensureDraft();
      if (!draft) throw new Error("Could not start a draft submission");
      for (const file of accepted) {
        const fd = new FormData();
        fd.append("file", file);
        const uploaded = await apiFetch<SubmissionFile>(
          `/assignments/submissions/${draft.id}/files`,
          { method: "POST", body: fd }
        );
        setCurrent((prev) =>
          prev && prev.id === draft.id
            ? { ...prev, files: [...prev.files, uploaded] }
            : prev
        );
        setMySubs((prev) =>
          prev.map((s) =>
            s.id === draft.id ? { ...s, files: [...s.files, uploaded] } : s
          )
        );
      }
      setMsg({
        type: "ok",
        text: `${accepted.length} file${accepted.length === 1 ? "" : "s"} uploaded. Review the previews below, then submit.`,
      });
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "Upload failed" });
    } finally {
      setUploading(false);
    }
  };

  const removeFile = async (file: SubmissionFile) => {
    if (!current) return;
    setRemovingId(file.id);
    setMsg(null);
    try {
      await apiFetch(`/assignments/submissions/${current.id}/files/${file.id}`, {
        method: "DELETE",
      });
      setCurrent((prev) =>
        prev ? { ...prev, files: prev.files.filter((f) => f.id !== file.id) } : prev
      );
      setMySubs((prev) =>
        prev.map((s) =>
          s.id === current.id
            ? { ...s, files: s.files.filter((f) => f.id !== file.id) }
            : s
        )
      );
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "Could not remove attachment" });
    } finally {
      setRemovingId(null);
    }
  };

  const saveDraft = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await apiFetch(`/assignments/${assignmentId}/submissions`, {
        method: "POST",
        body: JSON.stringify({
          description: description.trim() || null,
          github_url: githubUrl.trim() || null,
          status: "draft",
        }),
      });
      await load();
      setMsg({ type: "ok", text: "Draft saved. You can come back and finish it later." });
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "Could not save draft" });
    } finally {
      setSaving(false);
    }
  };

  const submitWork = async () => {
    setMsg(null);
    const hasText = Boolean(description.trim()) || Boolean(githubUrl.trim());
    const fileCount = current?.files.length || 0;
    if (!hasText && fileCount === 0) {
      setMsg({
        type: "err",
        text: "Add a written answer or at least one attachment before submitting.",
      });
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiFetch<{ id: string; version: number }>(
        `/assignments/${assignmentId}/submissions`,
        {
          method: "POST",
          body: JSON.stringify({
            description: description.trim() || null,
            github_url: githubUrl.trim() || null,
            status: "draft",
          }),
        }
      );
      const final = await apiFetch<{ version: number }>(
        `/assignments/submissions/${created.id}/submit`,
        {
          method: "POST",
          body: JSON.stringify({}),
        }
      );
      setConfirmation({ version: final.version ?? created.version ?? 1 });
      setDescription("");
      setGithubUrl("");
      seededFor.current = null;
      await load();
    } catch (e: any) {
      setMsg({ type: "err", text: e?.message || "Submission failed" });
    } finally {
      setSubmitting(false);
    }
  };

  const latest = mySubs[0] || null;
  const latestStatus = latest ? normalizeSubmissionStatus(latest.status) : null;
  const isLocked = Boolean(latestStatus && LOCKED.has(latestStatus));
  const needsResubmission = Boolean(latestStatus && RESUBMITTABLE.has(latestStatus));
  const editable = !isLocked;
  const feedbackSource =
    mySubs.find((s) => s.latest_review && ["resubmission_required", "rejected"].includes(normalizeSubmissionStatus(s.status))) ||
    (latest?.latest_review ? latest : null);

  if (loading) {
    return (
      <DashboardShell title="Assignment">
        <div className="flex items-center gap-2 text-muted">
          <Loader2 size={18} className="animate-spin" /> Loading assignment…
        </div>
      </DashboardShell>
    );
  }

  if (!assignment) {
    return (
      <DashboardShell title="Assignment">
        <div className="card-pad text-center">
          <AlertCircle className="mx-auto mb-3 text-red-500" size={36} />
          <p className="font-medium text-ink">Assignment not found</p>
          {msg && <p className="mt-1 text-sm text-muted">{msg.text}</p>}
          <Link href="/dashboard/assignments" className="btn-secondary mt-4 inline-flex">
            <ArrowLeft size={16} /> Back to assignments
          </Link>
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell title={assignment.title}>
      <div className="mx-auto max-w-4xl space-y-4">
        <Link
          href="/dashboard/assignments"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
        >
          <ArrowLeft size={15} /> All assignments
        </Link>

        {msg && (
          <div
            className={`rounded-lg border px-4 py-3 text-sm ${
              msg.type === "ok"
                ? "border-green-200 bg-green-50 text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
                : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
            }`}
            role="status"
          >
            {msg.text}
          </div>
        )}

        {confirmation && (
          <div className="card border-green-200 p-5 dark:border-green-500/30">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-300">
                <CheckCircle2 size={22} />
              </span>
              <div>
                <p className="font-semibold text-ink">Submission received</p>
                <p className="mt-0.5 text-sm text-muted">
                  Your work for “{assignment.title}” (version {confirmation.version}) was submitted
                  successfully. You&apos;ll be notified when a reviewer responds.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Link href="/dashboard/submissions" className="btn-secondary text-xs">
                    View my submissions
                  </Link>
                  <button
                    type="button"
                    onClick={() => setConfirmation(null)}
                    className="text-xs font-medium text-muted hover:text-ink"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Assignment brief */}
        <div className="card-pad">
          <div className="mb-3 flex flex-wrap gap-2">
            <span
              className={`badge ${
                assignment.priority === "high"
                  ? "badge-red"
                  : assignment.priority === "medium"
                  ? "badge-yellow"
                  : "badge-gray"
              }`}
            >
              {assignment.priority} priority
            </span>
            <span className="badge-gray">Max score: {assignment.max_score}</span>
            {latest && <SubmissionStatusBadge status={latest.status} />}
          </div>
          {assignment.description && (
            <p className="whitespace-pre-line text-sm text-muted">{assignment.description}</p>
          )}
          {assignment.instructions && (
            <div className="mt-4">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
                <BookOpen size={16} /> Instructions
              </h3>
              <div className="whitespace-pre-wrap rounded-lg border border-border bg-bg p-4 text-sm text-ink/80">
                {assignment.instructions}
              </div>
            </div>
          )}
          {assignment.files && assignment.files.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-semibold text-ink">Assignment Images</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {assignment.files.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    className="rounded-lg overflow-hidden border border-border bg-bg focus:outline-none focus:ring-2 focus:ring-primary/40"
                    onClick={() => setLightboxUrl(fileUrl(img.url || ""))}
                    title={img.file_name}
                  >
                    <img
                      src={fileUrl(img.url || "")}
                      alt={img.file_name}
                      className="w-full h-40 object-cover hover:opacity-90 transition-opacity"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                    />
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted mt-2">Click an image to view larger.</p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Calendar size={14} />
              {assignment.due_date ? `Due ${formatDate(assignment.due_date)}` : "No due date"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock size={14} />
              Version {latest?.version ?? 1}
            </span>
          </div>
        </div>

        {/* Reviewer feedback banner */}
        {feedbackSource?.latest_review && (
          <div
            className={`card p-4 sm:p-5 ${
              needsResubmission ? "border-yellow-300 dark:border-yellow-500/30" : ""
            }`}
          >
            <div className="flex items-center gap-2">
              <MessageSquare size={17} className="text-primary" />
              <h3 className="text-sm font-semibold text-ink">Reviewer feedback</h3>
              <SubmissionStatusBadge status={feedbackSource.status} className="ml-auto" />
            </div>
            {feedbackSource.latest_review.feedback ? (
              <p className="mt-2 whitespace-pre-line text-sm text-ink/80">
                {feedbackSource.latest_review.feedback}
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted">No written feedback was provided.</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
              {feedbackSource.latest_review.reviewer_name && (
                <span className="inline-flex items-center gap-1.5">
                  <Avatar
                    name={feedbackSource.latest_review.reviewer_name}
                    src={feedbackSource.latest_review.reviewer_avatar_url}
                    size={18}
                  />
                  {feedbackSource.latest_review.reviewer_name}
                </span>
              )}
              <span>{formatDate(feedbackSource.latest_review.created_at)}</span>
              {feedbackSource.latest_review.score != null && (
                <span>Score: {feedbackSource.latest_review.score}</span>
              )}
            </div>
            {needsResubmission && (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-yellow-50 px-3 py-2 text-sm text-yellow-800 dark:bg-yellow-500/10 dark:text-yellow-300">
                <RotateCcw size={15} />
                A resubmission was requested. Update your work below and submit again.
              </div>
            )}
          </div>
        )}

        {/* Locked submitted work */}
        {isLocked && (
          <div className="card-pad">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-ink">Your submission</h2>
                <p className="mt-0.5 text-sm text-muted">
                  {latestStatus === "accepted"
                    ? "This submission has been accepted. No further action is needed."
                    : latestStatus === "under_review"
                    ? "A reviewer is currently reviewing your work."
                    : "Your work has been submitted and is awaiting review."}
                </p>
              </div>
              <SubmissionStatusBadge status={latest?.status} />
            </div>
            <div className="mt-3 rounded-lg border border-border bg-surface p-3 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Clock size={13} /> Submitted {formatDate(latest?.submitted_at || latest?.created_at)}
              </span>
              {latest?.description && (
                <p className="mt-2 whitespace-pre-line text-sm text-ink/80">{latest.description}</p>
              )}
              {latest?.github_url && (
                <a
                  href={latest.github_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block break-all text-primary hover:underline"
                >
                  {latest.github_url}
                </a>
              )}
            </div>
            <div className="mt-3">
              <AttachmentGallery files={latest?.files || []} emptyLabel="No files were attached." />
            </div>
          </div>
        )}

        {/* Submission form */}
        {editable && (
          <div className="card-pad">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-ink">
                  {needsResubmission ? "Resubmit your work" : current ? "Continue your draft" : "Submit your work"}
                </h2>
                <p className="mt-0.5 text-sm text-muted">
                  Write your answer, attach images or documents, then review everything before submitting.
                </p>
              </div>
              {current && <SubmissionStatusBadge status="draft" />}
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="label" htmlFor="answer">
                  Written answer
                </label>
                <textarea
                  id="answer"
                  className="input min-h-[140px]"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what you built, how to test it, or any notes for reviewers…"
                />
              </div>

              <div>
                <label className="label" htmlFor="github">
                  GitHub repository URL <span className="font-normal text-muted">(optional)</span>
                </label>
                <input
                  id="github"
                  className="input"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/…"
                />
              </div>

              <div>
                <label className="label">Attachments</label>
                <label
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-black/[0.02] px-4 py-6 text-center transition-colors hover:border-primary/50 hover:bg-primary-light/40 dark:bg-white/[0.02] ${
                    uploading ? "pointer-events-none opacity-70" : ""
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.doc,.docx,.txt,.md,.csv,.ppt,.pptx,.xls,.xlsx,.zip"
                    className="hidden"
                    onChange={(e) => handleFiles(e.target.files)}
                  />
                  {uploading ? (
                    <>
                      <Loader2 size={22} className="mb-1 animate-spin text-primary" />
                      <span className="text-sm text-muted">Uploading…</span>
                    </>
                  ) : (
                    <>
                      <Upload size={22} className="mb-1 text-primary" />
                      <span className="text-sm font-medium text-ink">
                        Click to upload images or documents
                      </span>
                      <span className="mt-0.5 text-xs text-muted">
                        Images, PDF, Word, Excel, PowerPoint, text or ZIP · max 10MB each
                      </span>
                    </>
                  )}
                </label>
                <p className="mt-1 text-xs text-muted">
                  Attachments are uploaded securely and only visible to you and authorized reviewers.
                </p>
              </div>

              {current && current.files.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-medium text-ink">
                      Attached files ({current.files.length})
                    </p>
                    <p className="text-[11px] text-muted">Preview and remove before submitting</p>
                  </div>
                  <AttachmentGallery
                    files={current.files}
                    onRemove={removeFile}
                    removingId={removingId}
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={saveDraft}
                  disabled={saving || submitting || uploading}
                >
                  {saving ? <Loader2 size={16} className="animate-spin" /> : null}
                  {saving ? "Saving…" : "Save draft"}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={submitWork}
                  disabled={saving || submitting || uploading}
                >
                  {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  {submitting ? "Submitting…" : "Submit assignment"}
                </button>
              </div>
              <p className="text-xs text-muted">
                After submitting you cannot edit this attempt. If you need changes, wait for the
                reviewer to request a resubmission.
              </p>
            </div>
          </div>
        )}

        {/* Submission history */}
        {mySubs.length > 0 && (
          <div className="card">
            <div className="border-b border-border p-5">
              <h2 className="font-semibold text-ink">Submission history</h2>
              <p className="mt-0.5 text-sm text-muted">
                Every attempt for this assignment, with reviewer feedback.
              </p>
            </div>
            <ul className="divide-y divide-border">
              {mySubs.map((s) => (
                <li key={s.id} className="space-y-2 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-black/5 px-1.5 py-0.5 text-xs font-medium text-muted dark:bg-white/10">
                        v{s.version}
                      </span>
                      <SubmissionStatusBadge status={s.status} />
                      {current?.id === s.id && (
                        <span className="text-xs font-medium text-primary">Editing</span>
                      )}
                    </div>
                    <span className="text-xs text-muted">
                      {s.submitted_at ? formatDate(s.submitted_at) : formatDate(s.created_at)}
                    </span>
                  </div>
                  {s.description && (
                    <p className="line-clamp-3 whitespace-pre-line text-sm text-ink/75">{s.description}</p>
                  )}
                  <p className="text-xs text-muted">
                    {s.files.length} attachment{s.files.length === 1 ? "" : "s"}
                  </p>
                  {s.latest_review?.feedback && (
                    <div className="rounded-lg bg-black/[0.02] p-3 dark:bg-white/[0.03]">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Feedback</p>
                      <p className="mt-1 whitespace-pre-line text-sm text-ink/80">
                        {s.latest_review.feedback}
                      </p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="relative max-w-5xl max-h-[90vh] w-full flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="absolute -top-10 right-0 text-white hover:text-gray-200"
              onClick={() => setLightboxUrl(null)}
              aria-label="Close"
            >
              <X size={28} />
            </button>
            <img src={lightboxUrl} alt="Assignment" className="max-w-full max-h-[85vh] object-contain rounded-lg" />
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
