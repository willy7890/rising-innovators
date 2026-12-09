"use client";

import { useState } from "react";

/** Official Rising Innovators Hub logo (frontend/public/images/rising-innovators-logo.png). */
export const BRAND_LOGO_SRC = "/images/rising-innovators-logo.png";
export const BRAND_NAME = "Rising Innovators Hub";

type BrandLogoProps = {
  /** "full" keeps the whole artwork; "mark" is a compact left-anchored square crop. */
  variant?: "full" | "mark";
  /** Sizing/styling for the wrapper (width/height live here). */
  className?: string;
  imgClassName?: string;
};

/**
 * The official Rising Innovators Hub logo.
 *
 * - `variant="mark"` crops the artwork into a square (object-cover, left-anchored)
 *   for compact placements such as the collapsed sidebar and top navigation.
 * - `variant="full"` preserves the complete artwork and its aspect ratio
 *   (object-contain) — used where the full logo is displayed.
 *
 * If the logo file has not been placed at BRAND_LOGO_SRC yet, a simple brand
 * wordmark is shown instead so the layout never renders a broken image. The
 * official artwork replaces it automatically once the file exists.
 */
export function BrandLogo({ variant = "mark", className = "", imgClassName = "" }: BrandLogoProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    if (variant === "mark") {
      return (
        <span
          role="img"
          aria-label={BRAND_NAME}
          className={`inline-flex flex-none items-center justify-center rounded-xl bg-gradient-to-br from-green-500 via-primary to-[#0b6e00] font-display text-sm font-extrabold tracking-wide text-white shadow ${className}`}
        >
          RI
        </span>
      );
    }
    return (
      <span role="img" aria-label={BRAND_NAME} className={`inline-flex flex-col justify-center leading-tight ${className}`}>
        <span className="font-display text-[15px] font-extrabold text-ink">Rising Innovators</span>
        <span className="text-[10px] font-bold uppercase tracking-[0.38em] text-primary">Hub</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex flex-none overflow-hidden ${variant === "mark" ? "rounded-xl" : "rounded-lg"} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={BRAND_LOGO_SRC}
        alt="Rising Innovators Hub logo"
        draggable={false}
        onError={() => setFailed(true)}
        className={
          variant === "mark"
            ? `h-full w-full object-cover object-center ${imgClassName}`
            : `h-full w-auto max-w-full object-contain ${imgClassName}`
        }
      />
    </span>
  );
}

type BrandLockupProps = {
  className?: string;
  markClassName?: string;
  nameClassName?: string;
  subClassName?: string;
  /** Stack "Rising Innovators" over a tracked "Hub" sub-line instead of one line. */
  twoLine?: boolean;
};

/** Logo mark paired with the "Rising Innovators Hub" brand name. */
export function BrandLockup({
  className = "",
  markClassName = "h-9 w-9",
  nameClassName = "font-semibold text-ink",
  subClassName = "text-[10px] font-bold uppercase tracking-[0.38em] text-primary",
  twoLine = false,
}: BrandLockupProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <BrandLogo variant="mark" className={markClassName} />
      <span className={twoLine ? "leading-tight" : "min-w-0"}>
        <span className={`block ${nameClassName}`}>{twoLine ? "Rising Innovators" : BRAND_NAME}</span>
        {twoLine && <span className={`block ${subClassName}`}>Hub</span>}
      </span>
    </span>
  );
}
