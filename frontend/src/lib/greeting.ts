/**
 * Dynamic, time-based greeting utilities (pure & unit-testable).
 *
 * Periods (by hour of day in the target timezone):
 *   05:00–11:59  Good morning
 *   12:00–16:59  Good afternoon
 *   17:00–20:59  Good evening
 *   21:00–04:59  Good night
 *
 * Timezone policy: an explicitly supplied timezone wins; otherwise the
 * visitor's own local timezone (from Intl) is used so the greeting reflects
 * their local time; if that is unavailable we fall back to
 * Africa/Dar_es_Salaam. The backend server timezone is never consulted.
 */

export const DEFAULT_TIME_ZONE = "Africa/Dar_es_Salaam";

/** Local hours at which the greeting period changes. */
export const GREETING_BOUNDARIES = [5, 12, 17, 21] as const;

export type ZonedParts = {
  year: number;
  month: number; // 1–12
  day: number; // 1–31
  hour: number; // 0–23
  minute: number;
  second: number;
};

function normalizeHour(hour: number): number {
  const h = Math.floor(hour) % 24;
  return h < 0 ? h + 24 : h;
}

/** Greeting label for an hour of day (0–23). */
export function greetingForHour(hour: number): string {
  const h = normalizeHour(hour);
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  if (h >= 17 && h < 21) return "Good evening";
  return "Good night";
}

/** First (given) name from a full name, or null when missing/blank. */
export function firstNameOf(fullName?: string | null): string | null {
  if (!fullName) return null;
  const first = fullName.trim().split(/\s+/)[0];
  return first || null;
}

function isUsableTimeZone(timeZone: string): boolean {
  try {
    // Throws RangeError for unknown/invalid zones.
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve the timezone to greet in: explicit timezone → visitor's local
 * timezone → Africa/Dar_es_Salaam.
 */
export function resolveTimeZone(explicit?: string | null): string {
  if (explicit && isUsableTimeZone(explicit)) return explicit;
  try {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (local && isUsableTimeZone(local)) return local;
  } catch {
    // fall through to the default
  }
  return DEFAULT_TIME_ZONE;
}

/** Wall-clock parts of `date` as seen in `timeZone`. */
export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? NaN);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    // Some environments report hour "24" at midnight with hour12:false.
    hour: normalizeHour(get("hour")),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Hour of day (0–23) that `date` falls on in `timeZone`. */
export function getHourInTimeZone(date: Date, timeZone: string): number {
  return getZonedParts(date, timeZone).hour;
}

/** "Good morning" / "Good afternoon" / … for `date` in `timeZone`. */
export function greetingAt(date: Date, timeZone?: string | null): string {
  return greetingForHour(getHourInTimeZone(date, resolveTimeZone(timeZone)));
}

/**
 * Personalized greeting, e.g. "Good morning, Wilbard".
 * Falls back to the bare greeting ("Good morning") when no name is known.
 */
export function personalizedGreeting(
  fullName: string | null | undefined,
  date: Date,
  timeZone?: string | null,
): string {
  const greeting = greetingAt(date, timeZone);
  const first = firstNameOf(fullName);
  return first ? `${greeting}, ${first}` : greeting;
}

/** Convert a wall-clock time in `timeZone` to the corresponding UTC instant. */
export function zonedWallTimeToUtc(
  parts: { year: number; month: number; day: number; hour: number; minute?: number; second?: number },
  timeZone: string,
): Date {
  const { year, month, day, hour, minute = 0, second = 0 } = parts;
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let utcMs = targetAsUtc;
  // Two correction passes converge even across DST transitions: shift the
  // guess by the error between the wall time it lands on and the target.
  for (let i = 0; i < 2; i++) {
    const seen = getZonedParts(new Date(utcMs), timeZone);
    const seenAsUtc = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, seen.second);
    const error = seenAsUtc - targetAsUtc;
    if (error === 0) break;
    utcMs -= error;
  }
  return new Date(utcMs);
}

/**
 * Milliseconds from `now` until the next greeting boundary (05:00, 12:00,
 * 17:00 or 21:00) in `timeZone`. Always > 0 (clamped to a small minimum so
 * callers can schedule a single setTimeout that re-arms itself).
 */
export function msUntilNextGreetingBoundary(now: Date, timeZone?: string | null): number {
  const tz = resolveTimeZone(timeZone);
  const p = getZonedParts(now, tz);
  const nextHour = GREETING_BOUNDARIES.find((b) => b > p.hour);
  let { year, month, day } = p;
  let hour: number;
  if (nextHour !== undefined) {
    hour = nextHour;
  } else {
    hour = GREETING_BOUNDARIES[0];
    const tomorrow = new Date(Date.UTC(year, month - 1, day + 1));
    year = tomorrow.getUTCFullYear();
    month = tomorrow.getUTCMonth() + 1;
    day = tomorrow.getUTCDate();
  }
  const target = zonedWallTimeToUtc({ year, month, day, hour }, tz);
  const ms = target.getTime() - now.getTime();
  return ms > 0 ? ms : 1000;
}
