/**
 * Central API base URL — every frontend call (auth, profile, dashboard,
 * assignments, attendance, messages, notifications, websockets, file and
 * avatar uploads) goes through `API_BASE`/`API_ORIGIN` derived here, so no
 * call site hardcodes a host.
 *
 * Production (Vercel): NEXT_PUBLIC_API_URL=https://rising-innovators.onrender.com/api/v1
 * The value is normalized to end with exactly one `/api/v1` — an origin-only
 * value (`https://rising-innovators.onrender.com`) and a trailing slash are
 * accepted, and `/api/v1` is never duplicated.
 *
 * Local development only: falls back to http://localhost:8000/api/v1.
 * In production a missing (or localhost) value fails loudly instead of
 * silently falling back to localhost, which is unreachable from a deployed
 * browser (ERR_CONNECTION_REFUSED on localhost:8000).
 */
function resolveApiBase(): string {
  const raw = (process.env.NEXT_PUBLIC_API_URL || "").trim();
  if (raw) {
    const trimmed = raw.replace(/\/+$/, "");
    const base = trimmed.endsWith("/api/v1") ? trimmed : `${trimmed}/api/v1`;
    if (
      process.env.NODE_ENV === "production" &&
      /(^|\/\/)(localhost|127\.0\.0\.1)(:|$|\/)/.test(base)
    ) {
      throw new Error(
        `NEXT_PUBLIC_API_URL points at localhost (${base}) in a production build. ` +
          `Set NEXT_PUBLIC_API_URL=https://rising-innovators.onrender.com/api/v1 on Vercel and redeploy.`
      );
    }
    return base;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "NEXT_PUBLIC_API_URL is not set for this production build. " +
        "Set NEXT_PUBLIC_API_URL=https://rising-innovators.onrender.com/api/v1 on Vercel and redeploy; " +
        "refusing to fall back to http://localhost:8000."
    );
  }
  return "http://localhost:8000/api/v1";
}

export const API_BASE = resolveApiBase();
export const API_ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, "");

const ACCESS_KEY = "access_token";
const REFRESH_KEY = "refresh_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_KEY) || sessionStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_KEY) || sessionStorage.getItem(REFRESH_KEY);
}

/**
 * Persist tokens. `remember = true` (default, previous behaviour) stores in
 * localStorage so the session survives browser restarts; `false` stores in
 * sessionStorage so tokens are discarded when the tab/session ends.
 */
export function setTokens(access: string, refresh: string, remember = true) {
  const primary = remember ? localStorage : sessionStorage;
  const secondary = remember ? sessionStorage : localStorage;
  primary.setItem(ACCESS_KEY, access);
  primary.setItem(REFRESH_KEY, refresh);
  secondary.removeItem(ACCESS_KEY);
  secondary.removeItem(REFRESH_KEY);
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

/**
 * `fetch` only throws (TypeError: Failed to fetch) when the request never
 * reaches a server (browser console: ERR_CONNECTION_REFUSED). Turn that
 * cryptic failure into an actionable message for the current environment:
 * locally the backend usually is not running; in production it means the
 * deployed backend (or NEXT_PUBLIC_API_URL on Vercel) is wrong/down.
 */
async function fetchOrBackendDownError(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err: any) {
    const hint =
      process.env.NODE_ENV === "production"
        ? "The server may be starting up (Render free tier can take up to 60 seconds on first request) or temporarily unavailable. Please wait a moment and retry. If this continues, verify NEXT_PUBLIC_API_URL is set to the correct backend URL in Vercel."
        : "Start the whole app with ./scripts/dev.sh from the project root " +
          "(or: cd backend && uvicorn app.main:app --reload --port 8000), then retry.";
    throw new Error(`Unable to connect to the server (${API_ORIGIN}). ${hint}`);
  }
}

function shouldRedirectToLoginOnAuthFailure(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname;
  return !["/login", "/register", "/forgot-password", "/reset-password", "/verify-email", "/accept-invitation", "/about", "/"].includes(p);
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = headers["Content-Type"] || "application/json";
  }
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let res = await fetchOrBackendDownError(`${API_BASE}${path}`, { ...options, headers });

  if (res.status === 401 && getRefreshToken()) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      const token2 = getToken();
      if (token2) headers["Authorization"] = `Bearer ${token2}`;
      res = await fetchOrBackendDownError(`${API_BASE}${path}`, { ...options, headers });
    } else if (!getRefreshToken()) {
      // Refresh token was rejected/cleared; force re-auth.
      if (shouldRedirectToLoginOnAuthFailure()) {
        window.location.href = "/login";
      }
    }
  } else if (res.status === 401 && !getRefreshToken() && token) {
    // Had an access token but no refresh token; session cannot be recovered.
    clearTokens();
    if (shouldRedirectToLoginOnAuthFailure()) {
      window.location.href = "/login";
    }
  }

  if (!res.ok) {
    let detail = "Request failed";
    try {
      const data = await res.json();
      detail = data.detail || data.message || JSON.stringify(data);
    } catch {
      detail = res.statusText || `Request failed (${res.status})`;
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text);
}

let refreshPromise: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
  const refresh = getRefreshToken();
  if (!refresh) return false;
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    if (!res.ok) {
      // Only clear tokens when the server explicitly rejects the refresh token.
      // Transient 5xx/network issues should not log the user out.
      if ([400, 401, 403].includes(res.status)) {
        clearTokens();
      }
      return false;
    }
    const data = await res.json();
    if (!data?.access_token || !data?.refresh_token) {
      return false;
    }
    // Keep refreshed tokens in the same storage the refresh token came from.
    setTokens(data.access_token, data.refresh_token, !!localStorage.getItem(REFRESH_KEY));
    return true;
  } catch {
    // Network/transient error: keep tokens so a later attempt can succeed.
    return false;
  }
}

export async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export function fileUrl(path?: string | null) {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return `${API_ORIGIN}${path}`;
}

/**
 * Fetch a protected binary resource with the current bearer token.
 * Private submission attachments cannot be loaded through <img src> because
 * the browser does not attach Authorization headers, so authorised views
 * request them as blobs and create object URLs instead.
 */
export async function apiBlob(path: string): Promise<Blob> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let res = await fetchOrBackendDownError(`${API_BASE}${path}`, { headers });
  if (res.status === 401 && getRefreshToken()) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      const token2 = getToken();
      if (token2) headers["Authorization"] = `Bearer ${token2}`;
      res = await fetchOrBackendDownError(`${API_BASE}${path}`, { headers });
    } else if (!getRefreshToken()) {
      if (shouldRedirectToLoginOnAuthFailure()) {
        window.location.href = "/login";
      }
    }
  } else if (res.status === 401 && !getRefreshToken() && token) {
    clearTokens();
    if (shouldRedirectToLoginOnAuthFailure()) {
      window.location.href = "/login";
    }
  }
  if (!res.ok) {
    throw new Error(`Unable to load file (${res.status})`);
  }
  return res.blob();
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "download";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a tick to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Download a protected file (keeps its original filename). */
export async function downloadFile(path: string, filename: string) {
  const blob = await apiBlob(path);
  triggerBrowserDownload(blob, filename);
}
