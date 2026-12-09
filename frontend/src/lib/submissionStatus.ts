export type SubmissionStatusMeta = {
  label: string;
  badgeClass: string;
  dotClass: string;
  description: string;
};

const META: Record<string, SubmissionStatusMeta> = {
  draft: {
    label: "Draft",
    badgeClass: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300",
    dotClass: "bg-slate-400",
    description: "Not submitted yet",
  },
  submitted: {
    label: "Submitted",
    badgeClass: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
    dotClass: "bg-blue-500",
    description: "Awaiting review",
  },
  under_review: {
    label: "Under Review",
    badgeClass: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
    dotClass: "bg-violet-500",
    description: "A reviewer is evaluating this",
  },
  accepted: {
    label: "Accepted",
    badgeClass: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
    dotClass: "bg-green-500",
    description: "Accepted by a reviewer",
  },
  resubmission_required: {
    label: "Resubmission Required",
    badgeClass: "bg-yellow-50 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300",
    dotClass: "bg-yellow-500",
    description: "The member must revise and submit again",
  },
  rejected: {
    label: "Rejected",
    badgeClass: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
    dotClass: "bg-red-500",
    description: "Not accepted",
  },
};

const ALIASES: Record<string, string> = {
  approved: "accepted",
  needs_improvement: "resubmission_required",
};

export function normalizeSubmissionStatus(status?: string | null): string {
  const key = (status || "").toLowerCase();
  return ALIASES[key] || key || "submitted";
}

export function submissionStatusMeta(status?: string | null): SubmissionStatusMeta {
  const key = normalizeSubmissionStatus(status);
  return (
    META[key] || {
      label: key ? key.replace(/_/g, " ") : "Unknown",
      badgeClass: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300",
      dotClass: "bg-gray-400",
      description: "",
    }
  );
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function fileKind(file: { file_type?: string | null; file_name: string; is_image?: boolean }) {
  const name = (file.file_name || "").toLowerCase();
  const type = (file.file_type || "").toLowerCase();
  if (file.is_image || type.startsWith("image/")) return "image";
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  return "other";
}
