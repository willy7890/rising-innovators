import { submissionStatusMeta } from "@/lib/submissionStatus";

export function SubmissionStatusBadge({
  status,
  className = "",
}: {
  status?: string | null;
  className?: string;
}) {
  const meta = submissionStatusMeta(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}
