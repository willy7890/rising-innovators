"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch, API_BASE, getToken } from "@/lib/api";
import { Avatar } from "@/components/ui/Avatar";

export default function AdminSessionAttendancePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [data, setData] = useState<any>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [manualUserId, setManualUserId] = useState("");
  const [manualStatus, setManualStatus] = useState("present");
  const [users, setUsers] = useState<any[]>([]);

  const load = async () => {
    try {
      const d = await apiFetch<any>(`/attendance/sessions/${id}/records`);
      setData(d);
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };
  useEffect(() => {
    if (!id) return;
    load();
    apiFetch<any[]>("/users").then(setUsers).catch(()=>{});
    // Live view: refresh check-ins regularly so new arrivals appear
    // without a manual reload (realtime socket events also push to staff).
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 8000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const exportCsv = async () => {
    const token = getToken();
    const res = await fetch(`${API_BASE}/attendance/sessions/${id}/export`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { setMsg({ type: "err", text: "Export failed" }); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `attendance-${id}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const saveManual = async () => {
    if (!manualUserId) return;
    setMsg(null);
    try {
      await apiFetch(`/attendance/sessions/${id}/manual?user_id=${encodeURIComponent(manualUserId)}&status_val=${encodeURIComponent(manualStatus)}`, { method: "POST" });
      setMsg({ type: "ok", text: "Attendance record updated (audited)." });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const s = data?.session;
  const summary = data?.summary;
  const records = data?.records || [];
  const notCheckedIn = data?.not_checked_in || [];
  const isOnline = s?.attendance_mode === "online";

  return (
    <DashboardShell title={s ? `Attendance: ${s.title}` : "Session Attendance"}>
      <div className="space-y-6">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}

        {s && (
          <div className="card-pad flex flex-wrap items-center gap-3">
            <span className={`badge ${isOnline ? "badge-blue" : "badge-gray"}`}>{isOnline ? "Online session" : "Physical session"}</span>
            <span className={`badge ${s.is_open ? "badge-green" : "badge-gray"}`}>{s.is_open ? "Check-in open" : "Check-in closed"}</span>
            {s.attendance_code && (
              <span className="text-sm text-muted">
                Attendance code: <span className="font-mono font-semibold text-ink">{s.attendance_code}</span>
                {s.attendance_code_expires_at ? <> · expires {new Date(s.attendance_code_expires_at).toLocaleString()}</> : null}
              </span>
            )}
            {!isOnline && s.latitude != null && (
              <span className="text-sm text-muted">Venue radius: {s.radius_meters}m</span>
            )}
          </div>
        )}

        {summary && (
          <div className="grid sm:grid-cols-2 xl:grid-cols-5 gap-4">
            {[
              ["Registered members", summary.total_registered_members],
              ["Present", summary.present],
              ["Late", summary.late],
              ["Absent", summary.absent],
              ["Checked in", summary.checked_in],
            ].map(([label, value]) => (
              <div key={String(label)} className="card-pad">
                <p className="text-sm text-muted">{label}</p>
                <p className="mt-2 text-3xl font-semibold text-ink">{String(value)}</p>
              </div>
            ))}
          </div>
        )}

        <div className="card-pad flex flex-col md:flex-row gap-3 md:items-end">
          <div className="flex-1">
            <label className="label">Manual correction (authorized admin action, audited)</label>
            <select className="input" value={manualUserId} onChange={e => setManualUserId(e.target.value)}>
              <option value="">Select member...</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.full_name} ({u.email})</option>)}
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select className="input" value={manualStatus} onChange={e => setManualStatus(e.target.value)}>
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="absent">Absent</option>
            </select>
          </div>
          <button className="btn-primary" onClick={saveManual}>Save correction</button>
          <button className="btn-secondary" onClick={exportCsv}>Export CSV</button>
        </div>

        <div className="card">
          <div className="p-5 border-b border-border">
            <h2 className="font-semibold text-ink">Attendance records</h2>
            <p className="text-sm text-muted mt-1">{isOnline
              ? "Online check-ins are recorded with the session QR/code — no location is collected."
              : "Location is captured once at check-in and used for verification only."}</p>
          </div>
          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead><tr><th>Member</th><th>Status</th><th>Method</th><th>Check-in time</th><th>Distance</th><th>Notes</th></tr></thead>
              <tbody>
                {records.map((r: any) => (
                  <tr key={r.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar name={r.user_name} src={r.avatar_url} size={32} />
                        <div>
                          <p className="font-medium text-ink">{r.user_name}</p>
                          <p className="text-xs text-muted">{r.user_email}</p>
                        </div>
                      </div>
                    </td>
                    <td><span className={`badge ${r.status === "present" ? "badge-green" : r.status === "late" ? "badge-yellow" : "badge-red"}`}>{r.status}</span></td>
                    <td className="text-muted capitalize">{r.check_in_method}</td>
                    <td className="text-muted">{r.check_in_time ? new Date(r.check_in_time).toLocaleString() : "—"}</td>
                    <td className="text-muted">{r.distance_meters != null ? `${Math.round(r.distance_meters)} m` : "—"}</td>
                    <td className="text-muted text-xs max-w-xs truncate">{r.notes || "—"}</td>
                  </tr>
                ))}
                {records.length === 0 && <tr><td colSpan={6} className="text-center text-muted py-8">No attendance records yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        {notCheckedIn.length > 0 && (
          <div className="card">
            <div className="p-5 border-b border-border">
              <h2 className="font-semibold text-ink">Not checked in ({notCheckedIn.length})</h2>
              <p className="text-sm text-muted mt-1">Approved members with no attendance record for this session.</p>
            </div>
            <div className="divide-y divide-border">
              {notCheckedIn.map((u: any) => (
                <div key={u.user_id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-ink truncate">{u.user_name}</p>
                    <p className="text-xs text-muted truncate">{u.user_email}</p>
                  </div>
                  <span className="badge badge-yellow shrink-0">Absent</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
