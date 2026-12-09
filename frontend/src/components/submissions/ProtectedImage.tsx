"use client";

import { ImageOff, Loader2 } from "lucide-react";
import { useProtectedBlob } from "./useProtectedBlob";

type Props = {
  src: string;
  alt: string;
  className?: string;
  onClick?: () => void;
  /** Fit the image inside its container instead of cropping. */
  contain?: boolean;
};

/**
 * Renders an authorization-protected image via an authenticated blob request.
 * Shows a skeleton while loading and a graceful fallback when the file cannot
 * be read (missing on disk, lost access, network error, etc).
 */
export function ProtectedImage({ src, alt, className = "", onClick, contain = false }: Props) {
  const { url, loading, error } = useProtectedBlob(src);

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center bg-black/5 dark:bg-white/5 ${className}`}
        aria-busy="true"
        aria-label={`Loading ${alt}`}
      >
        <Loader2 size={22} className="animate-spin text-muted" />
      </div>
    );
  }

  if (error || !url) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-black/5 px-2 text-center text-muted dark:bg-white/5 ${className}`}
        title={error || "Image unavailable"}
      >
        <ImageOff size={20} />
        <span className="text-[11px] leading-tight">Preview unavailable</span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      onClick={onClick}
      className={`${contain ? "object-contain" : "object-cover"} ${onClick ? "cursor-zoom-in" : ""} ${className}`}
    />
  );
}
