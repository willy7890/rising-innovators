"use client";

import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch, API_BASE, getToken } from "@/lib/api";
import type { Session } from "@/lib/types";
import { QRCodeSVG } from "qrcode.react";

export default function AdminSessionsPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [form, setForm] = useState({
    title: "", description: "", session_type: "workshop", attendance_mode: "physical", location_name: "",
    latitude: "", longitude: "", radius_meters: "100",
    start_time: "", end_time: "", attendance_code: ""
  });
  const isOnlineForm = form.attendance_mode === "online";
  const [qrSessionId, setQrSessionId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedSessions, setSelectedSessions] = useState<Set<string>>(new Set());

  function toLocalInput(iso?: string | null) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const load = () => apiFetch<Session[]>("/attendance/sessions").then(setSessions).catch((e) => setMsg({ type: "err", text: e.message }));
  useEffect(() => { load(); }, []);

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const payload: any = {
        ...form,
        radius_meters: isOnlineForm ? 100 : Number(form.radius_meters || 100),
        latitude: isOnlineForm ? null : (form.latitude ? Number(form.latitude) : null),
        longitude: isOnlineForm ? null : (form.longitude ? Number(form.longitude) : null),
        start_time: new Date(form.start_time).toISOString(),
        end_time: new Date(form.end_time).toISOString(),
      };
      if (editingId) {
        await apiFetch(`/attendance/sessions/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) });
        setMsg({ type: "ok", text: "Session updated." });
      } else {
        await apiFetch("/attendance/sessions", { method: "POST", body: JSON.stringify(payload) });
        setMsg({ type: "ok", text: "Session created." });
      }
      setForm({ title: "", description: "", session_type: "workshop", attendance_mode: "physical", location_name: "", latitude: "", longitude: "", radius_meters: "100", start_time: "", end_time: "", attendance_code: "" });
      setEditingId(null);
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const startEdit = (s: Session) => {
    setEditingId(s.id);
    setForm({
      title: s.title || "",
      description: s.description || "",
      session_type: s.session_type || "workshop",
      attendance_mode: s.attendance_mode || "physical",
      location_name: s.location_name || "",
      latitude: s.latitude != null ? String(s.latitude) : "",
      longitude: s.longitude != null ? String(s.longitude) : "",
      radius_meters: String(s.radius_meters || 100),
      start_time: toLocalInput(s.start_time),
      end_time: toLocalInput(s.end_time),
      attendance_code: s.attendance_code || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm({ title: "", description: "", session_type: "workshop", attendance_mode: "physical", location_name: "", latitude: "", longitude: "", radius_meters: "100", start_time: "", end_time: "", attendance_code: "" });
  };

  const toggle = async (s: Session) => {
    try { await apiFetch(`/attendance/sessions/${s.id}/${s.is_open ? "close" : "open"}`, { method: "POST" }); load(); }
    catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const regenQr = async (s: Session) => {
    try { await apiFetch(`/attendance/sessions/${s.id}/qr/regenerate`, { method: "POST" }); setQrSessionId(s.id); setMsg({ type: "ok", text: "QR code regenerated." }); load(); }
    catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };
  const disableQr = async (s: Session) => {
    try { await apiFetch(`/attendance/sessions/${s.id}/qr/disable`, { method: "POST" }); setMsg({ type: "ok", text: "QR code disabled." }); load(); }
    catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };
  const regenCode = async (s: Session) => {
    try { await apiFetch(`/attendance/sessions/${s.id}/code/regenerate`, { method: "POST" }); setMsg({ type: "ok", text: "Attendance code regenerated. The previous code no longer works." }); load(); }
    catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };
  const disableCode = async (s: Session) => {
    try { await apiFetch(`/attendance/sessions/${s.id}/code/disable`, { method: "POST" }); setMsg({ type: "ok", text: "Attendance code revoked." }); load(); }
    catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const deleteSession = async (s: Session) => {
    const ok = window.confirm(`Delete session "${s.title}"?\n\nThis will permanently delete the session and ALL its attendance records. This cannot be undone.`);
    if (!ok) return;
    try {
      await apiFetch(`/attendance/sessions/${s.id}`, { method: "DELETE" });
      setMsg({ type: "ok", text: "Session deleted (attendance records removed)." });
      setSelectedSessions((prev) => { const n = new Set(prev); n.delete(s.id); return n; });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const toggleSelectSession = (id: string) => {
    setSelectedSessions((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const toggleSelectAllSessions = () => {
    if (selectedSessions.size === sessions.length) setSelectedSessions(new Set());
    else setSelectedSessions(new Set(sessions.map((s) => s.id)));
  };
  const bulkDeleteSessions = async () => {
    if (selectedSessions.size === 0) return;
    const ok = window.confirm(`Delete ${selectedSessions.size} selected session(s)?\n\nThis will permanently delete each session and ALL its attendance records. This cannot be undone.`);
    if (!ok) return;
    try {
      const res = await apiFetch<{ deleted_sessions: number; deleted_attendance_records: number }>("/attendance/sessions/bulk-delete", { method: "POST", body: JSON.stringify({ ids: Array.from(selectedSessions) }) });
      setMsg({ type: "ok", text: `Deleted ${res.deleted_sessions} session(s) and ${res.deleted_attendance_records} attendance record(s).` });
      setSelectedSessions(new Set());
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const exportCsv = async (id: string) => {
    const token = getToken();
    const res = await fetch(`${API_BASE}/attendance/sessions/${id}/export`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { setMsg({ type: "err", text: "Export failed" }); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `attendance-${id}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) { setMsg({ type: "err", text: "Geolocation is not supported in this browser." }); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm(f => ({ ...f, latitude: String(pos.coords.latitude), longitude: String(pos.coords.longitude) }));
        setMsg({ type: "ok", text: `Location captured (accuracy ~${Math.round(pos.coords.accuracy)}m).` });
      },
      (err) => setMsg({ type: "err", text: `Could not get location: ${err.message}. Please allow location permission or enter coordinates manually.` }),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const checkInUrl = (s: Session) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/dashboard/attendance?session=${encodeURIComponent(s.id)}&token=${encodeURIComponent(s.qr_token || "")}`;
  };

  return (
    <DashboardShell title="Manage Sessions">
      <div className="space-y-6">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}

        <form onSubmit={submitForm} className="card-pad space-y-4">
          <h2 className="font-semibold text-ink">{editingId ? "Edit attendance session" : "Create attendance session"}</h2>
          <div className="grid md:grid-cols-3 gap-4">
            <div><label className="label">Title</label><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} required /></div>
            <div>
              <label className="label">Session type *</label>
              <select className="input" value={form.attendance_mode} onChange={e => setForm({ ...form, attendance_mode: e.target.value })} required>
                <option value="physical">Physical (GPS check-in)</option>
                <option value="online">Online (QR / code check-in)</option>
              </select>
            </div>
            <div><label className="label">Category (optional)</label><input className="input" value={form.session_type} onChange={e => setForm({ ...form, session_type: e.target.value })} placeholder="workshop / meetup / training" /></div>
          </div>
          <div><label className="label">Description</label><textarea className="input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
          <div className="grid md:grid-cols-2 gap-4">
            <div><label className="label">Start time</label><input type="datetime-local" className="input" value={form.start_time} onChange={e => setForm({ ...form, start_time: e.target.value })} required /></div>
            <div><label className="label">End time</label><input type="datetime-local" className="input" value={form.end_time} onChange={e => setForm({ ...form, end_time: e.target.value })} required /></div>
          </div>
          {isOnlineForm ? (
            <div className="p-3 rounded-lg bg-primary-light/40 border border-border text-sm text-ink">
              <p className="font-medium">Online session</p>
              <p className="text-muted mt-1">Members check in from anywhere with the session QR code or attendance code. No GPS location is requested or verified, and there is no distance restriction. A unique code is generated automatically when the session is opened (or set your own below); it expires when the check-in window closes.</p>
            </div>
          ) : (
            <>
              <div className="grid md:grid-cols-3 gap-4">
                <div><label className="label">Location name</label><input className="input" value={form.location_name} onChange={e => setForm({ ...form, location_name: e.target.value })} /></div>
                <div><label className="label">Latitude</label><input className="input" value={form.latitude} onChange={e => setForm({ ...form, latitude: e.target.value })} placeholder="e.g. -6.7924" /></div>
                <div><label className="label">Longitude</label><input className="input" value={form.longitude} onChange={e => setForm({ ...form, longitude: e.target.value })} placeholder="e.g. 39.2083" /></div>
              </div>
              <div className="flex flex-wrap gap-3 items-end">
                <div className="w-48"><label className="label">Radius (meters)</label><input className="input" type="number" value={form.radius_meters} onChange={e => setForm({ ...form, radius_meters: e.target.value })} /></div>
                <button type="button" className="btn-secondary" onClick={useMyLocation}>Use my current location</button>
              </div>
              <p className="text-xs text-muted">Set venue lat/lng + radius to enforce GPS verification. GPS is captured only when a member checks in (no continuous tracking). For production, use HTTPS so mobile browsers allow location.</p>
            </>
          )}
          <div className="flex flex-wrap gap-3 items-end">
            <div className="flex-1 min-w-[220px]"><label className="label">{isOnlineForm ? "Attendance code (optional — auto-generated if blank)" : "Attendance code (optional fallback)"}</label><input className="input" value={form.attendance_code} onChange={e => setForm({ ...form, attendance_code: e.target.value })} placeholder="e.g. RI-2026" /></div>
          </div>
          <div className="flex gap-2">
            <button className="btn-primary" type="submit">{editingId ? "Save changes" : "Create session"}</button>
            {editingId && <button type="button" className="btn-secondary" onClick={cancelEdit}>Cancel</button>}
          </div>
        </form>

        <div className="card">
          <div className="p-5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {sessions.length > 0 && (
                <label className="inline-flex items-center gap-2 text-sm text-muted">
                  <input type="checkbox" checked={sessions.length > 0 && selectedSessions.size === sessions.length} onChange={toggleSelectAllSessions} />
                  Select all
                </label>
              )}
              <h2 className="font-semibold text-ink">Sessions</h2>
            </div>
            {selectedSessions.size > 0 && (
              <button className="btn-secondary text-xs text-red-600" onClick={bulkDeleteSessions}>Delete selected ({selectedSessions.size})</button>
            )}
          </div>
          <div className="divide-y divide-border">
            {sessions.length === 0 ? <div className="p-6 text-sm text-muted">No sessions yet.</div> : sessions.map((s) => (
              <div key={s.id} className="p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <input type="checkbox" className="mt-1" checked={selectedSessions.has(s.id)} onChange={() => toggleSelectSession(s.id)} />
                    <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-medium text-ink">{s.title}</h3>
                      {(() => {
                        const now = new Date();
                        const end = new Date(s.end_time);
                        const start = new Date(s.start_time);
                        if (end < now) return <span className="badge badge-gray">Completed</span>;
                        if (start > now) return <span className="badge badge-yellow">Upcoming</span>;
                        return <span className="badge badge-blue">In progress</span>;
                      })()}
                      <span className={`badge ${s.is_open ? "badge-green" : "badge-gray"}`}>{s.is_open ? "Open" : "Closed"}</span>
                      <span className={`badge ${s.attendance_mode === "online" ? "badge-blue" : "badge-gray"}`}>{s.attendance_mode === "online" ? "Online" : "Physical"}</span>
                    </div>
                    <p className="text-sm text-muted mt-1">{s.description || "No description"}</p>
                    <div className="text-xs text-muted mt-2 space-y-1">
                      <p>{new Date(s.start_time).toLocaleString()} — {new Date(s.end_time).toLocaleString()}</p>
                      {s.attendance_code ? <p>{s.attendance_mode === "online" ? "Attendance code" : "Fallback code"}: <span className="font-mono font-semibold text-ink">{s.attendance_code}</span>{s.attendance_code_expires_at ? <> · expires {new Date(s.attendance_code_expires_at).toLocaleString()}</> : null}</p> : null}
                      {s.attendance_mode !== "online" && s.latitude != null && <p>Venue: {s.latitude}, {s.longitude} (radius {s.radius_meters}m)</p>}
                      {s.qr_expires_at && <p>QR expires: {new Date(s.qr_expires_at).toLocaleString()}</p>}
                    </div>
                      </div>
                    </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button className="btn-secondary" onClick={() => toggle(s)}>{s.is_open ? "Close" : "Open"}</button>
                    <button className="btn-secondary" onClick={() => regenQr(s)}>Generate/Regenerate QR</button>
                    <button className="btn-secondary" onClick={() => disableQr(s)}>Disable QR</button>
                    {s.attendance_mode === "online" && <button className="btn-secondary" onClick={() => regenCode(s)}>Regenerate code</button>}
                    {s.attendance_mode === "online" && s.attendance_code && <button className="btn-secondary" onClick={() => disableCode(s)}>Revoke code</button>}
                    <button className="btn-secondary" onClick={() => startEdit(s)}>Edit</button>
                    <button className="btn-secondary" onClick={() => exportCsv(s.id)}>Export CSV</button>
                    <a className="btn-secondary" href={`/admin/sessions/${s.id}`}>View attendance</a>
                    <button className="btn-secondary text-red-600" onClick={() => deleteSession(s)}>Delete</button>
                  </div>
                </div>

                {s.qr_token && (
                  <div className="border border-border rounded-lg p-4 bg-bg flex flex-col md:flex-row gap-4 items-start">
                    <div className="bg-white p-3 rounded-lg border border-border">
                      <QRCodeSVG value={checkInUrl(s)} size={180} includeMargin />
                    </div>
                    <div className="text-sm">
                      <p className="font-medium text-ink">Scan to check in</p>
                      <p className="text-muted mt-1">{s.attendance_mode === "online"
                        ? "Members scan this QR (or enter the attendance code) to check in from anywhere — no GPS location is requested for online sessions."
                        : "Members scan this QR, sign in if needed, allow GPS, and submit one-time check-in for this session."}</p>
                      <p className="text-xs text-muted mt-2 break-all"><span className="font-medium text-ink">Check-in link:</span> {checkInUrl(s)}</p>
                      <div className="flex gap-2 mt-3">
                        <button className="btn-secondary text-xs" onClick={() => navigator.clipboard.writeText(checkInUrl(s))}>Copy link</button>
                        <button className="btn-secondary text-xs" onClick={() => window.print()}>Print</button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
