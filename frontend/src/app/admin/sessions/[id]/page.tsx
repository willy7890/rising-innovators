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
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [memberSearch, setMemberSearch] = useState("");
  const [quickSelected, setQuickSelected] = useState<Set<string>>(new Set());
  const [assistReason, setAssistReason] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);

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
      const res = await apiFetch<any>(`/attendance/sessions/${id}/manual?user_id=${encodeURIComponent(manualUserId)}&status_val=${encodeURIComponent(manualStatus)}`, { method: "POST" });
      setMsg({ type: "ok", text: res.already_existed ? "Existing attendance updated (audited)." : "Attendance added (ADMIN_MANUAL, audited)." });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const quickAddBulk = async () => {
    if (quickSelected.size === 0) { setMsg({ type: "err", text: "Select at least one member." }); return; }
    setQuickBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<any>(`/attendance/sessions/${id}/manual-bulk`, {
        method: "POST",
        body: JSON.stringify({ user_ids: Array.from(quickSelected), reason: assistReason.trim() || null, status: "present" }),
      });
      setMsg({ type: "ok", text: `Added ${res.added} member(s). Skipped ${res.skipped} (already recorded or not found).` });
      setQuickSelected(new Set());
      setAssistReason("");
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setQuickBusy(false); }
  };

  const deleteRecord = async (recordId: string) => {
    if (!window.confirm("Delete this attendance record? This action is audited.")) return;
    try {
      await apiFetch(`/attendance/records/${recordId}`, { method: "DELETE" });
      setMsg({ type: "ok", text: "Attendance record deleted." });
      setSelected((prev) => { const n = new Set(prev); n.delete(recordId); return n; });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const bulkDeleteRecords = async () => {
    if (selected.size === 0) return;
    if (!window.confirm(`Delete ${selected.size} selected attendance record(s)? This is audited.`)) return;
    try {
      await apiFetch(`/attendance/records/bulk-delete`, { method: "POST", body: JSON.stringify({ ids: Array.from(selected) }) });
      setMsg({ type: "ok", text: "Selected attendance records deleted." });
      setSelected(new Set());
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const toggleSelect = (rid: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(rid)) n.delete(rid); else n.add(rid);
      return n;
    });
  };
  const toggleSelectAll = () => {
    if (selected.size === records.length) setSelected(new Set());
    else setSelected(new Set(records.map((r: any) => r.id)));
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

        <div className="card-pad space-y-4">
          <h3 className="font-semibold text-ink">Quick Attendance / Assist Member (ADMIN_MANUAL)</h3>
          <p className="text-sm text-muted">Search members, select one or more, optionally add a reason (e.g. QR issue, network problem), then mark them present. Existing check-ins (QR/GPS) are never overwritten silently.</p>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="label">Search members (name/email)</label>
              <input className="input" value={memberSearch} onChange={e => setMemberSearch(e.target.value)} placeholder="Type to filter..." />
              <div className="mt-2 max-h-48 overflow-y-auto border border-border rounded-lg p-2 space-y-1">
                {users.filter((u: any) => {
                  const q = memberSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (u.full_name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q);
                }).slice(0, 50).map((u: any) => (
                  <label key={u.id} className="flex items-center gap-2 text-sm cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 p-1 rounded">
                    <input type="checkbox" checked={quickSelected.has(u.id)} onChange={() => {
                      setQuickSelected((prev) => { const n = new Set(prev); if (n.has(u.id)) n.delete(u.id); else n.add(u.id); return n; });
                    }} />
                    <span className="truncate">{u.full_name} <span className="text-muted">({u.email})</span></span>
                  </label>
                ))}
                {users.length === 0 && <p className="text-xs text-muted p-2">Loading members...</p>}
              </div>
              <p className="text-xs text-muted mt-1">{quickSelected.size} selected</p>
            </div>
            <div className="space-y-3">
              <div>
                <label className="label">Reason / note (optional)</label>
                <input className="input" value={assistReason} onChange={e => setAssistReason(e.target.value)} placeholder="e.g. QR issue, network problem, assisted check-in" />
              </div>
              <button className="btn-primary w-full md:w-auto" onClick={quickAddBulk} disabled={quickBusy || quickSelected.size === 0}>
                {quickBusy ? "Adding..." : `Mark ${quickSelected.size || ""} as Present (ADMIN_MANUAL)`}
              </button>
            </div>
          </div>
        </div>

        <div className="card-pad flex flex-col md:flex-row gap-3 md:items-end">
          <div className="flex-1">
            <label className="label">Manual correction (update existing record status/note)</label>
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
          <div className="p-5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-ink">Attendance records</h2>
              <p className="text-sm text-muted mt-1">{isOnline
                ? "Online check-ins are recorded with the session QR/code — no location is collected."
                : "Location is captured once at check-in and used for verification only."}</p>
            </div>
            {records.length > 0 && (
              <button className="btn-secondary text-xs" onClick={bulkDeleteRecords} disabled={selected.size === 0}>
                Delete selected ({selected.size})
              </button>
            )}
          </div>
          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead><tr>
                <th><input type="checkbox" checked={records.length > 0 && selected.size === records.length} onChange={toggleSelectAll} /></th>
                <th>Member</th><th>Status</th><th>Method</th><th>Check-in time</th><th>Distance</th><th>Notes</th><th>Actions</th>
              </tr></thead>
              <tbody>
                {records.map((r: any) => (
                  <tr key={r.id}>
                    <td><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleSelect(r.id)} /></td>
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
                    <td className="text-muted capitalize">
                      {r.check_in_method}
                      {(r.added_by_admin || (r.check_in_method || "").toUpperCase() === "ADMIN_MANUAL") && (
                        <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">Added by Admin</span>
                      )}
                    </td>
                    <td className="text-muted">{r.check_in_time ? new Date(r.check_in_time).toLocaleString() : "—"}</td>
                    <td className="text-muted">{r.distance_meters != null ? `${Math.round(r.distance_meters)} m` : "—"}</td>
                    <td className="text-muted text-xs max-w-xs truncate" title={r.notes || ""}>
                      {r.notes || "—"}
                      {r.verified_by_name && (r.added_by_admin || (r.check_in_method || "").toUpperCase() === "ADMIN_MANUAL") && (
                        <span className="block text-[10px] text-muted">by {r.verified_by_name}</span>
                      )}
                    </td>
                    <td><button className="btn-secondary text-xs text-red-600" onClick={() => deleteRecord(r.id)}>Delete</button></td>
                  </tr>
                ))}
                {records.length === 0 && <tr><td colSpan={8} className="text-center text-muted py-8">No attendance records yet.</td></tr>}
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
