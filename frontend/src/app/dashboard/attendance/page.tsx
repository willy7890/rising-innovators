"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { Session } from "@/lib/types";
import { MapPin, QrCode, Clock, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

type GeoState = {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  status: "idle" | "capturing" | "ready" | "error";
  message?: string;
};

function AttendanceContent() {
  const searchParams = useSearchParams();
  const qrSessionId = searchParams.get("session") || "";
  const qrToken = searchParams.get("token") || "";

  const [sessions, setSessions] = useState<Session[]>([]);
  const [myAttendance, setMyAttendance] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: "ok" | "err" | "info"; text: string } | null>(null);
  const [code, setCode] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [resolvedSession, setResolvedSession] = useState<Session | null>(null);
  const [geo, setGeo] = useState<GeoState>({ status: "idle" });

  const load = async () => {
    setLoading(true);
    try {
      const [s, m] = await Promise.all([apiFetch<Session[]>("/attendance/sessions"), apiFetch<any[]>("/attendance/my")]);
      setSessions(s);
      setMyAttendance(m);
    } catch (e: any) {
      setMessage({ type: "err", text: e.message || "Failed to load attendance data." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Resolve QR token from URL (one-tap QR flow)
  useEffect(() => {
    const run = async () => {
      if (!qrToken) return;
      try {
        const res = await apiFetch<{ session: Session; valid: boolean }>(`/attendance/check-in/resolve?token=${encodeURIComponent(qrToken)}`);
        setResolvedSession(res.session);
        if (res.session.attendance_mode === "online") {
          // Online session: no GPS is requested — the QR/code is enough.
          setMessage({ type: "info", text: `QR code verified for "${res.session.title}". Tap check-in to record your attendance — no location needed.` });
        } else {
          setMessage({ type: "info", text: `QR code verified for "${res.session.title}". Confirm your location to complete check-in.` });
          // Pre-capture location for convenience (user still clicks check-in)
          captureLocation();
        }
      } catch (e: any) {
        setMessage({ type: "err", text: e.message || "Invalid or expired QR code." });
      }
    };
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrToken]);

  const checkedInSessionIds = useMemo(() => new Set(myAttendance.map((a) => a.session_id)), [myAttendance]);

  const captureLocation = () => {
    if (!navigator.geolocation) {
      setGeo({ status: "error", message: "GPS is not supported by this browser. Use a mobile browser with location support or ask an admin for the attendance code fallback." });
      return;
    }
    setGeo({ status: "capturing", message: "Requesting your location. Please allow location permission..." });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo({
          status: "ready",
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          message: `Location captured (accuracy ~${Math.round(pos.coords.accuracy)}m).`,
        });
      },
      (err) => {
        let msg = "Could not get your location.";
        if (err.code === err.PERMISSION_DENIED) msg = "Location permission was denied. Please allow location access for this site and try again. If GPS is unavailable, ask an admin for the authorized attendance code fallback.";
        else if (err.code === err.POSITION_UNAVAILABLE) msg = "Your location is unavailable. Move to an open area or enable device location services, then try again.";
        else if (err.code === err.TIMEOUT) msg = "Location request timed out. Please try again in an area with better GPS signal.";
        setGeo({ status: "error", message: msg });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const checkIn = async (sessionId: string, method: "gps" | "code" | "online") => {
    setBusy(sessionId);
    setMessage(null);
    try {
      const payload: any = {};
      const tokenToUse = (resolvedSession?.id === sessionId && qrToken) ? qrToken : undefined;
      if (tokenToUse) payload.qr_token = tokenToUse;

      // ONLINE sessions: QR/code credential only — geolocation is never
      // requested, captured or sent.
      if (method === "online") {
        if (!tokenToUse) {
          const c = (code[sessionId] || "").trim();
          if (!c) { setMessage({ type: "err", text: "Enter the attendance code or scan the session QR code first." }); setBusy(null); return; }
          payload.attendance_code = c;
        }
        await apiFetch(`/attendance/sessions/${sessionId}/check-in`, { method: "POST", body: JSON.stringify(payload) });
        setMessage({ type: "ok", text: "Check-in successful. Your attendance has been recorded." });
        await load();
        return;
      }

      if (method === "code") {
        const c = (code[sessionId] || "").trim();
        if (!c) { setMessage({ type: "err", text: "Enter the attendance code first." }); setBusy(null); return; }
        payload.attendance_code = c;
      }

      // For QR or GPS check-in, capture/use GPS once.
      if (method === "gps" || tokenToUse) {
        let g = geo;
        if (g.status !== "ready" || g.latitude == null || g.longitude == null) {
          // capture now (synchronously waiting via Promise)
          g = await new Promise<GeoState>((resolve) => {
            if (!navigator.geolocation) {
              resolve({ status: "error", message: "GPS is not supported by this browser. Use a mobile browser with location support or ask an admin for the attendance code fallback." });
              return;
            }
            setGeo({ status: "capturing", message: "Requesting your location. Please allow location permission..." });
            navigator.geolocation.getCurrentPosition(
              (pos) => resolve({
                status: "ready",
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
                message: `Location captured (accuracy ~${Math.round(pos.coords.accuracy)}m).`,
              }),
              (err) => {
                let msg = "Could not get your location.";
                if (err.code === err.PERMISSION_DENIED) msg = "Location permission was denied. Please allow location access for this site and try again. If GPS is unavailable, ask an admin for the authorized attendance code fallback.";
                else if (err.code === err.POSITION_UNAVAILABLE) msg = "Your location is unavailable. Move to an open area or enable device location services, then try again.";
                else if (err.code === err.TIMEOUT) msg = "Location request timed out. Please try again in an area with better GPS signal.";
                resolve({ status: "error", message: msg });
              },
              { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
            );
          });
          setGeo(g);
        }
        if (g.status !== "ready" || g.latitude == null || g.longitude == null) {
          setMessage({ type: "err", text: g.message || "Location is required for check-in. Please allow GPS permission and try again." });
          setBusy(null);
          return;
        }
        payload.latitude = g.latitude;
        payload.longitude = g.longitude;
        payload.accuracy = g.accuracy;
      }

      await apiFetch(`/attendance/sessions/${sessionId}/check-in`, { method: "POST", body: JSON.stringify(payload) });
      setMessage({ type: "ok", text: "Check-in successful. Your attendance has been recorded." });
      await load();
    } catch (e: any) {
      setMessage({ type: "err", text: e.message || "Check-in failed." });
      // Refresh so duplicate state is reflected
      try { const m = await apiFetch<any[]>("/attendance/my"); setMyAttendance(m); } catch {}
    } finally {
      setBusy(null);
    }
  };

  const sessionToShow = useMemo(() => {
    // If came from QR link, show that session at top (even if not in open list somehow)
    const fromQr = resolvedSession || sessions.find(s => s.id === qrSessionId) || null;
    const rest = sessions.filter(s => !fromQr || s.id !== fromQr.id);
    return { fromQr, rest };
  }, [sessions, resolvedSession, qrSessionId]);

  const renderSession = (s: Session, highlight = false) => {
    const done = checkedInSessionIds.has(s.id);
    const isOnline = s.attendance_mode === "online";
    const hasGeoConfigured = !isOnline && s.latitude != null && s.longitude != null;
    return (
      <div key={s.id} className={`card-pad ${highlight ? "ring-2 ring-primary/30 border-primary/30" : ""}`}>
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-ink">{s.title}</h3>
              <span className={`badge ${s.is_open ? "badge-green" : "badge-gray"}`}>{s.is_open ? "Open" : "Closed"}</span>
              <span className={`badge ${isOnline ? "badge-blue" : "badge-gray"}`}>{isOnline ? "Online" : "Physical"}</span>
              {highlight && <span className="badge badge-blue">From QR code</span>}
              {done && <span className="badge badge-green"><CheckCircle2 size={12} className="mr-1" />Checked in</span>}
            </div>
            <p className="text-sm text-muted mt-1">{s.description || "No description"}</p>
            <div className="flex flex-wrap gap-4 mt-3 text-xs text-muted">
              <span className="inline-flex items-center gap-1"><Clock size={14} /> {new Date(s.start_time).toLocaleString()}</span>
              {!isOnline && s.location_name && <span className="inline-flex items-center gap-1"><MapPin size={14} /> {s.location_name}</span>}
              <span>Type: {s.session_type}</span>
              {isOnline && <span>Online check-in — no location needed</span>}
              {hasGeoConfigured && <span>GPS verification required (within {s.radius_meters}m)</span>}
            </div>
            {s.qr_expires_at && <p className="text-xs text-muted mt-2">QR expires: {new Date(s.qr_expires_at).toLocaleString()}</p>}
          </div>

          <div className="w-full lg:w-auto lg:min-w-[320px] space-y-3">
            {done ? (
              <div className="p-3 rounded-lg bg-green-50 text-green-800 border border-green-100 text-sm">
                You have already checked in for this session.
              </div>
            ) : !s.is_open ? (
              <div className="p-3 rounded-lg bg-black/5 dark:bg-surface/5 text-ink border border-border text-sm">
                This session is not open for check-in.
              </div>
            ) : isOnline ? (
              <>
                <div className="flex gap-2">
                  <input className="input uppercase" placeholder="Attendance code" value={code[s.id] || ""} onChange={e => setCode({ ...code, [s.id]: e.target.value })} />
                  <button className="btn-primary shrink-0" disabled={busy === s.id} onClick={() => checkIn(s.id, "online")}>
                    {busy === s.id ? <><Loader2 size={16} className="animate-spin mr-2" />Checking in...</> : <><QrCode size={16} className="mr-2" />Check in online</>}
                  </button>
                </div>
                <p className="text-xs text-muted">Enter the code shown by the host, or scan the session QR code. You can join from anywhere — your location is not requested.</p>
              </>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <button className="btn-primary" disabled={busy === s.id} onClick={() => checkIn(s.id, "gps")}>
                    {busy === s.id ? <><Loader2 size={16} className="animate-spin mr-2" />Checking in...</> : <><MapPin size={16} className="mr-2" />Check in with GPS</>}
                  </button>
                  <button className="btn-secondary" type="button" onClick={captureLocation} disabled={geo.status === "capturing"}>
                    {geo.status === "capturing" ? "Capturing..." : "Capture location"}
                  </button>
                </div>
                <div className="flex gap-2">
                  <input className="input" placeholder="Attendance code (fallback)" value={code[s.id] || ""} onChange={e => setCode({ ...code, [s.id]: e.target.value })} />
                  <button className="btn-secondary" disabled={busy === s.id} onClick={() => checkIn(s.id, "code")}>
                    <QrCode size={16} className="mr-2" />Use code
                  </button>
                </div>
                <p className="text-xs text-muted">Location is captured once when you check in. We do not track your location continuously.</p>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {message && (
        <div className={`p-3 rounded-lg text-sm border flex gap-2 items-start ${
          message.type === "ok" ? "bg-green-50 text-green-700 border-green-100" :
          message.type === "info" ? "bg-blue-50 text-blue-700 border-blue-100" :
          "bg-red-50 text-red-700 border-red-100"
        }`}>
          {message.type === "ok" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertCircle size={16} className="mt-0.5 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* GPS status — physical sessions only; online sessions never need it */}
      {(resolvedSession?.attendance_mode !== "online") && sessions.some((s) => s.attendance_mode !== "online") && (
      <div className="card-pad">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-ink">Location status</h2>
            <p className="text-sm text-muted mt-1">
              {geo.status === "idle" && "Location not captured yet. It will be requested when you check in."}
              {geo.status === "capturing" && (geo.message || "Requesting location...")}
              {geo.status === "ready" && (geo.message || "Location ready.")}
              {geo.status === "error" && (geo.message || "Location error.")}
            </p>
            {geo.status === "ready" && (
              <p className="text-xs text-muted mt-1">Lat: {geo.latitude?.toFixed(6)}, Lng: {geo.longitude?.toFixed(6)} (accuracy {Math.round(geo.accuracy || 0)}m)</p>
            )}
          </div>
          <button className="btn-secondary" onClick={captureLocation} disabled={geo.status === "capturing"}>
            {geo.status === "capturing" ? "Capturing..." : geo.status === "ready" ? "Refresh location" : "Allow location"}
          </button>
        </div>
      </div>
      )}

      {loading ? (
        <div className="card-pad text-muted">Loading...</div>
      ) : (
        <>
          {sessionToShow.fromQr && (
            <div className="space-y-3">
              <h2 className="font-semibold text-ink">Session from QR code</h2>
              {renderSession(sessionToShow.fromQr, true)}
            </div>
          )}

          <div className="space-y-4">
            <h2 className="font-semibold text-ink">Available sessions</h2>
            {sessionToShow.rest.length === 0 && !sessionToShow.fromQr ? (
              <div className="card-pad text-muted">No sessions available.</div>
            ) : sessionToShow.rest.map((s) => renderSession(s))}
          </div>

          <div className="card">
            <div className="p-5 border-b border-border">
              <h2 className="font-semibold text-ink">My attendance history</h2>
            </div>
            <div className="table-wrap border-0 rounded-none">
              <table className="table">
                <thead><tr><th>Session</th><th>Status</th><th>Method</th><th>Checked in</th><th>Distance</th></tr></thead>
                <tbody>
                  {myAttendance.map((a) => (
                    <tr key={a.id}>
                      <td className="text-muted font-mono text-xs">{a.session_id.slice(0, 8)}...</td>
                      <td><span className={`badge ${a.status === "present" ? "badge-green" : a.status === "late" ? "badge-yellow" : "badge-gray"}`}>{a.status}</span></td>
                      <td className="text-muted capitalize">{a.check_in_method}</td>
                      <td className="text-muted">{a.check_in_time ? new Date(a.check_in_time).toLocaleString() : "—"}</td>
                      <td className="text-muted">{a.distance_meters != null ? `${Math.round(a.distance_meters)} m` : "—"}</td>
                    </tr>
                  ))}
                  {myAttendance.length === 0 && <tr><td colSpan={5} className="text-center text-muted py-8">No attendance records yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function AttendancePage() {
  return (
    <DashboardShell title="Attendance">
      <Suspense fallback={<div className="card-pad text-muted">Loading...</div>}>
        <AttendanceContent />
      </Suspense>
    </DashboardShell>
  );
}
