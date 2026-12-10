"use client";

import { useEffect, useState } from "react";
import { fileUrl } from "@/lib/api";

type Props = {
  name?: string | null;
  src?: string | null;
  size?: number; // px
  className?: string;
};

function initials(name?: string | null) {
  if (!name) return "U";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Avatar({ name, src, size = 40, className = "" }: Props) {
  const url = src ? fileUrl(src) : "";
  const style = { width: size, height: size };
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  if (url && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={name || "Avatar"}
        style={style}
        onError={() => setBroken(true)}
        className={`rounded-full object-cover border border-border bg-gray-100 ${className}`}
      />
    );
  }
  return (
    <div
      style={style}
      className={`rounded-full bg-primary-light text-primary flex items-center justify-center font-semibold border border-primary/10 ${className}`}
      aria-label={name || "Avatar"}
    >
      <span style={{ fontSize: Math.max(12, Math.round(size * 0.38)) }}>{initials(name)}</span>
    </div>
  );
}
