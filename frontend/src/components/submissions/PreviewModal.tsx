"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, RotateCcw, X, ZoomIn, ZoomOut, AlertCircle } from "lucide-react";
import { downloadFile } from "@/lib/api";
import type { SubmissionFile } from "@/lib/types";
import { fileKind } from "@/lib/submissionStatus";
import { useProtectedBlob } from "./useProtectedBlob";

type Props = {
  file: SubmissionFile;
  onClose: () => void;
};

export function PreviewModal({ file, onClose }: Props) {
  const kind = fileKind(file);
  const { url, loading, error } = useProtectedBlob(file.content_url);
  const [zoom, setZoom] = useState(1);
  const [downloading, setDownloading] = useState(false);

  const close = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (kind === "image") {
        if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)));
        if (e.key === "-") setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)));
        if (e.key === "0") setZoom(1);
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [close, kind]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadFile(file.download_url, file.file_name);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-black/85 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={file.file_name}>
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white/90">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{file.file_name}</p>
          <p className="text-xs text-white/50">{kind === "pdf" ? "Document preview" : "Image preview"}</p>
        </div>
        <div className="flex items-center gap-1">
          {kind === "image" && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))}
                className="rounded-lg p-2 text-white/80 hover:bg-white/10 disabled:opacity-40"
                disabled={zoom <= 1}
                aria-label="Zoom out"
                title="Zoom out (-)"
              >
                <ZoomOut size={18} />
              </button>
              <span className="w-12 text-center text-xs tabular-nums text-white/70">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
                className="rounded-lg p-2 text-white/80 hover:bg-white/10 disabled:opacity-40"
                disabled={zoom >= 4}
                aria-label="Zoom in"
                title="Zoom in (+)"
              >
                <ZoomIn size={18} />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="rounded-lg p-2 text-white/80 hover:bg-white/10"
                aria-label="Reset zoom"
                title="Reset zoom (0)"
              >
                <RotateCcw size={17} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="ml-1 inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/20"
          >
            {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            <span className="hidden sm:inline">Download</span>
          </button>
          <button
            type="button"
            onClick={close}
            className="rounded-lg p-2 text-white/80 hover:bg-white/10"
            aria-label="Close preview"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-auto p-3 sm:p-6" onClick={close}>
        {loading && <Loader2 size={36} className="animate-spin text-white/70" />}
        {!loading && error && (
          <div className="flex flex-col items-center gap-2 text-center text-white/70">
            <AlertCircle size={30} />
            <p className="text-sm">{error}</p>
          </div>
        )}
        {!loading && !error && url && kind === "image" && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt={file.file_name}
            onClick={(e) => e.stopPropagation()}
            style={{ transform: `scale(${zoom})` }}
            className="max-h-full max-w-full origin-center rounded-md object-contain shadow-2xl transition-transform duration-150"
          />
        )}
        {!loading && !error && url && kind === "pdf" && (
          <iframe
            src={url}
            title={file.file_name}
            onClick={(e) => e.stopPropagation()}
            className="h-full w-full max-w-5xl rounded-lg bg-white shadow-2xl"
          />
        )}
        {!loading && !error && url && kind === "other" && (
          <div className="rounded-xl bg-white/10 px-6 py-8 text-center text-white/80">
            <p className="mb-3 text-sm">This file type cannot be previewed in the browser.</p>
            <button type="button" onClick={handleDownload} className="btn-primary">
              <Download size={16} /> Download {file.file_name}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
