"use client";

import { useState } from "react";
import {
  Download,
  Eye,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Loader2,
  Presentation,
  Trash2,
  File as FileIcon,
} from "lucide-react";
import { downloadFile } from "@/lib/api";
import type { SubmissionFile } from "@/lib/types";
import { fileKind, formatBytes } from "@/lib/submissionStatus";
import { ProtectedImage } from "./ProtectedImage";
import { PreviewModal } from "./PreviewModal";

type Props = {
  files: SubmissionFile[];
  /** When provided, each attachment gets a remove button (member editing only). */
  onRemove?: (file: SubmissionFile) => void;
  removingId?: string | null;
  emptyLabel?: string;
};

function iconFor(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return FileText;
  if (lower.endsWith(".zip") || lower.endsWith(".rar") || lower.endsWith(".7z")) return FileArchive;
  if (lower.endsWith(".xls") || lower.endsWith(".xlsx") || lower.endsWith(".csv")) return FileSpreadsheet;
  if (lower.endsWith(".ppt") || lower.endsWith(".pptx")) return Presentation;
  if (lower.endsWith(".doc") || lower.endsWith(".docx") || lower.endsWith(".txt") || lower.endsWith(".md")) return FileText;
  return FileIcon;
}

function DownloadButton({ file, compact = false }: { file: SubmissionFile; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await downloadFile(file.download_url, file.file_name);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-ink hover:bg-black/5 disabled:opacity-60 dark:hover:bg-white/10 ${compact ? "p-1" : "px-2.5 py-1.5"}`}
      aria-label={`Download ${file.file_name}`}
      title={`Download ${file.file_name}`}
    >
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
      {!compact && "Download"}
    </button>
  );
}

export function AttachmentGallery({ files, onRemove, removingId, emptyLabel = "No attachments uploaded." }: Props) {
  const [preview, setPreview] = useState<SubmissionFile | null>(null);

  if (!files.length) {
    return <p className="text-sm text-muted">{emptyLabel}</p>;
  }

  const images = files.filter((f) => fileKind(f) === "image");
  const documents = files.filter((f) => fileKind(f) !== "image");

  return (
    <div className="space-y-4">
      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {images.map((file) => (
            <div key={file.id} className="group relative overflow-hidden rounded-xl border border-border bg-surface">
              <ProtectedImage
                src={file.content_url}
                alt={file.file_name}
                onClick={() => setPreview(file)}
                className="aspect-square w-full"
              />
              <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-1.5">
                <p className="min-w-0 truncate text-[11px] text-muted" title={file.file_name}>
                  {file.file_name}
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreview(file)}
                    className="rounded-md p-1 text-muted hover:text-primary"
                    aria-label={`View ${file.file_name}`}
                    title="View full size"
                  >
                    <Eye size={14} />
                  </button>
                  <DownloadButton file={file} compact />
                </div>
              </div>
              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(file)}
                  disabled={removingId === file.id}
                  className="absolute right-2 top-2 rounded-full bg-black/55 p-1.5 text-white opacity-0 transition-opacity hover:bg-red-600 focus:opacity-100 group-hover:opacity-100 disabled:opacity-70"
                  aria-label={`Remove ${file.file_name}`}
                  title="Remove attachment"
                >
                  {removingId === file.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {documents.length > 0 && (
        <ul className="space-y-2">
          {documents.map((file) => {
            const Icon = iconFor(file.file_name);
            const isPdf = fileKind(file) === "pdf";
            return (
              <li
                key={file.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary">
                  <Icon size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink" title={file.file_name}>
                    {file.file_name}
                  </p>
                  <p className="text-xs text-muted">
                    {isPdf ? "PDF document" : "File"} · {formatBytes(file.file_size)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {isPdf && (
                    <button
                      type="button"
                      onClick={() => setPreview(file)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Eye size={13} /> Preview
                    </button>
                  )}
                  <DownloadButton file={file} />
                  {onRemove && (
                    <button
                      type="button"
                      onClick={() => onRemove(file)}
                      disabled={removingId === file.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-60 dark:border-red-500/30 dark:hover:bg-red-500/10"
                      aria-label={`Remove ${file.file_name}`}
                    >
                      {removingId === file.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                      Remove
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {preview && <PreviewModal file={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
