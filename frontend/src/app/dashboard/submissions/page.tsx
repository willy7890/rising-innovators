"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { MySubmission } from "@/lib/types";
import { normalizeSubmissionStatus } from "@/lib/submissionStatus";
import { SubmissionStatusBadge } from "@/components/submissions/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { BookOpen, Clock, FileText, Loader2, MessageSquare, Paperclip, RotateCcw } from "lucide-react";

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

export default function MySubmissionsPage() {
  const [subs, setSubs] = useState<MySubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<MySubmission[]>("/assignments/submissions/my")
      .then(setSubs)
      .catch((e) => setError(e?.message || "Unable to load submissions"))
      .finally(() => setLoading(false));
  }, []);

  const grouped = subs.reduce<Record<string, MySubmission[]>>((acc, s) => {
    const key = s.assignment_id;
    (acc[key] = acc[key] || []).push(s);
    return acc;
  }, {});

  return (
    <DashboardShell title="My Submissions">
      <div className="space-y-4">
        <div className="card-pad">
          <h2 className="font-semibold text-ink">Track your work</h2>
          <p className="mt-1 text-sm text-muted">
            See the status of everything you&apos;ve submitted, read reviewer feedback, and resubmit
            when requested.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="card flex items-center gap-2 p-6 text-muted">
            <Loader2 size={18} className="animate-spin" /> Loading submissions…
          </div>
        ) : subs.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={BookOpen}
              title="No submissions yet"
              description="Open an assignment to read the instructions and submit your work."
            />
            <div className="pb-6 text-center">
              <Link href="/dashboard/assignments" className="btn-primary inline-flex">
                <BookOpen size={16} /> Browse assignments
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(grouped).map(([assignmentId, attempts]) => {
              const latest = attempts[0];
              const status = normalizeSubmissionStatus(latest.status);
              return (
                <div key={assignmentId} className="card">
                  <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/assignments/${assignmentId}`}
                        className="text-base font-semibold text-ink hover:text-primary"
                      >
                        {latest.assignment_title || "Assignment"}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} />
                          {latest.submitted_at
                            ? `Submitted ${formatDate(latest.submitted_at)}`
                            : "Draft · not submitted"}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <FileText size={12} />
                          {attempts.length} attempt{attempts.length === 1 ? "" : "s"}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SubmissionStatusBadge status={latest.status} />
                      <Link
                        href={`/dashboard/assignments/${assignmentId}`}
                        className={`btn-secondary text-xs ${status === "resubmission_required" ? "border-yellow-300" : ""}`}
                      >
                        {status === "draft" ? "Continue draft" : status === "resubmission_required" ? "Resubmit" : "Open"}
                      </Link>
                    </div>
                  </div>

                  <div className="space-y-3 p-4 sm:p-5">
                    {latest.description && (
                      <p className="line-clamp-3 whitespace-pre-line text-sm text-ink/80">
                        {latest.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Paperclip size={13} />
                        {latest.files.length} attachment{latest.files.length === 1 ? "" : "s"}
                      </span>
                      <span>Version {latest.version}</span>
                      {latest.latest_review?.reviewer_name && (
                        <span>Reviewed by {latest.latest_review.reviewer_name}</span>
                      )}
                    </div>

                    {latest.latest_review?.feedback && (
                      <div className="rounded-lg border border-border bg-black/[0.02] p-3 dark:bg-white/[0.03]">
                        <div className="flex items-center gap-2">
                          <MessageSquare size={14} className="text-primary" />
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Reviewer feedback
                          </p>
                        </div>
                        <p className="mt-1 whitespace-pre-line text-sm text-ink/85">
                          {latest.latest_review.feedback}
                        </p>
                        <p className="mt-1 text-[11px] text-muted">
                          {formatDate(latest.latest_review.created_at)}
                          {latest.latest_review.score != null
                            ? ` · Score: ${latest.latest_review.score}`
                            : ""}
                        </p>
                      </div>
                    )}

                    {status === "resubmission_required" && (
                      <div className="flex items-center gap-2 rounded-lg bg-yellow-50 px-3 py-2 text-sm text-yellow-800 dark:bg-yellow-500/10 dark:text-yellow-300">
                        <RotateCcw size={15} /> A resubmission was requested. Open the assignment to
                        revise and submit again.
                      </div>
                    )}

                    {attempts.length > 1 && (
                      <details className="group">
                        <summary className="cursor-pointer text-xs font-medium text-muted hover:text-ink">
                          Previous attempts ({attempts.length - 1})
                        </summary>
                        <ul className="mt-2 space-y-2">
                          {attempts.slice(1).map((s) => (
                            <li
                              key={s.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs text-muted"
                            >
                              <span className="flex items-center gap-2">
                                <span className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                                  v{s.version}
                                </span>
                                <SubmissionStatusBadge status={s.status} />
                              </span>
                              <span>{formatDate(s.submitted_at || s.created_at)}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
