"use client";

import { useEffect, useMemo, useState } from "react";
import {
  msUntilNextGreetingBoundary,
  personalizedGreeting,
  resolveTimeZone,
} from "@/lib/greeting";

/**
 * Personalized, time-based welcome heading for the main dashboard.
 *
 * The period (morning/afternoon/evening/night) is derived from the visitor's
 * local timezone (Africa/Dar_es_Salaam fallback) via `lib/greeting`, and the
 * first name comes from the authenticated user's profile. A single timer is
 * armed for the exact moment the next period begins (re-armed after firing),
 * and becoming visible again re-checks the time — throttled background timers
 * can never leave a stale greeting on screen. No polling, no refresh needed.
 */
export function DashboardGreeting({ fullName }: { fullName?: string | null }) {
  const timeZone = useMemo(() => resolveTimeZone(), []);
  // Null until mounted: avoids SSR/hydration mismatch (server time != local).
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
  }, []);

  useEffect(() => {
    if (!now) return;
    const delay = msUntilNextGreetingBoundary(now, timeZone);
    const timer = setTimeout(() => setNow(new Date()), delay);
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(new Date());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [now, timeZone]);

  const greeting = now ? personalizedGreeting(fullName, now, timeZone) : "Welcome";
  const dateLabel = now
    ? new Intl.DateTimeFormat(undefined, {
        timeZone,
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(now)
    : null;

  return (
    <section className="mb-6">
      {/* key re-triggers the subtle entrance animation when the period changes */}
      <h1 key={greeting} className="welcome-heading" aria-live="polite">
        {greeting}
      </h1>
      {dateLabel && <p className="mt-1.5 text-sm text-muted">{dateLabel}</p>}
    </section>
  );
}
