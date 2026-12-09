"use client";

import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import { Avatar } from "@/components/ui/Avatar";
import type { MemberInvitation } from "@/lib/types";

export default function AdminMembersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<MemberInvitation[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [inviteMsg, setInviteMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", phone_number: "", role: "MEMBER", department: "" });
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);

  const loadUsers = () => apiFetch<any[]>("/users").then(setUsers).catch((e) => setMsg({ type: "err", text: e.message }));
  const loadInvites = () => apiFetch<MemberInvitation[]>("/users/invitations").then(setInvitations).catch(() => {});
  const load = () => { loadUsers(); loadInvites(); };
  useEffect(() => { load(); }, []);

  const updateUser = async (id: string, data: any) => {
    setMsg(null);
    try {
      await apiFetch(`/users/${id}`, { method: "PATCH", body: JSON.stringify(data) });
      setMsg({ type: "ok", text: "User updated." });
      loadUsers();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const createInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteMsg(null);
    setLastInviteLink(null);
    setCreating(true);
    try {
      const res = await apiFetch<any>("/users/invitations", { method: "POST", body: JSON.stringify(form) });
      setInviteMsg({ type: "ok", text: res.message || "Invitation created." });
      setLastInviteLink(res.invite_link || null);
      setForm({ full_name: "", email: "", phone_number: "", role: "MEMBER", department: "" });
      load();
    } catch (e: any) {
      setInviteMsg({ type: "err", text: e.message || "Failed to create invitation." });
    } finally {
      setCreating(false);
    }
  };

  const resendInvite = async (id: string) => {
    setInviteMsg(null); setLastInviteLink(null);
    try {
      const res = await apiFetch<any>(`/users/invitations/${id}/resend`, { method: "POST" });
      setInviteMsg({ type: "ok", text: res.message || "Invitation resent." });
      setLastInviteLink(res.invite_link || null);
      loadInvites();
    } catch (e: any) { setInviteMsg({ type: "err", text: e.message }); }
  };

  const revokeInvite = async (id: string) => {
    if (!confirm("Revoke this invitation? The link will stop working.")) return;
    setInviteMsg(null); setLastInviteLink(null);
    try {
      await apiFetch<any>(`/users/invitations/${id}/revoke`, { method: "POST" });
      setInviteMsg({ type: "ok", text: "Invitation revoked." });
      loadInvites();
    } catch (e: any) { setInviteMsg({ type: "err", text: e.message }); }
  };

  const copyLink = async (link: string) => {
    try { await navigator.clipboard.writeText(link); setInviteMsg({ type: "ok", text: "Invitation link copied." }); }
    catch { setInviteMsg({ type: "err", text: "Could not copy link. Please copy it manually." }); }
  };

  return (
    <DashboardShell title="Members">
      <div className="space-y-6">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}

        <div className="card-pad">
          <h2 className="font-semibold text-ink">Add member (invitation)</h2>
          <p className="text-sm text-muted mt-1">Register a member using details you already have. The member will set their own password via a secure invitation link. No password is sent or shown to admins.</p>
          {inviteMsg && <div className={`mt-4 p-3 rounded-lg text-sm border ${inviteMsg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{inviteMsg.text}</div>}
          {lastInviteLink && (
            <div className="mt-4 p-3 rounded-lg border border-blue-100 bg-blue-50 text-sm">
              <p className="font-medium text-blue-900">Admin-only invitation link (email delivery is not configured)</p>
              <p className="text-blue-800 break-all mt-1">{lastInviteLink}</p>
              <button className="btn-secondary text-xs mt-2" onClick={() => copyLink(lastInviteLink)}>Copy link</button>
            </div>
          )}
          <form onSubmit={createInvite} className="mt-4 grid md:grid-cols-2 gap-4">
            <div><label className="label">Full name</label><input className="input" value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} required /></div>
            <div><label className="label">Email address</label><input className="input" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required /></div>
            <div><label className="label">Phone number</label><input className="input" value={form.phone_number} onChange={e => setForm({ ...form, phone_number: e.target.value })} placeholder="+255712345678" /></div>
            <div>
              <label className="label">Role</label>
              <select className="input" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
                <option value="MEMBER">MEMBER</option>
                <option value="COORDINATOR">COORDINATOR</option>
                <option value="MODERATOR">MODERATOR</option>
                <option value="REVIEWER">REVIEWER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
            <div className="md:col-span-2"><label className="label">Department / group (optional)</label><input className="input" value={form.department} onChange={e => setForm({ ...form, department: e.target.value })} /></div>
            <div className="md:col-span-2"><button className="btn-primary" type="submit" disabled={creating}>{creating ? "Creating invitation..." : "Create invitation"}</button></div>
          </form>
        </div>

        <div className="card">
          <div className="p-5 border-b border-border">
            <h2 className="font-semibold text-ink">Invitations</h2>
            <p className="text-sm text-muted mt-1">Track invitation status. You can resend or revoke pending invitations.</p>
          </div>
          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Status</th><th>Expires</th><th>Actions</th></tr></thead>
              <tbody>
                {invitations.map((inv) => (
                  <tr key={inv.id}>
                    <td className="font-medium text-ink">{inv.full_name}</td>
                    <td className="text-muted">{inv.email}</td>
                    <td className="text-muted">{inv.phone_number || "—"}</td>
                    <td><span className="badge-gray">{inv.role_name}</span></td>
                    <td>
                      <span className={`badge ${inv.status === "accepted" ? "badge-green" : inv.status === "pending" ? "badge-yellow" : inv.status === "expired" ? "badge-red" : "badge-gray"}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td className="text-muted text-xs">{new Date(inv.expires_at).toLocaleString()}</td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        {inv.status !== "accepted" && inv.status !== "cancelled" && (
                          <button className="btn-secondary text-xs px-2 py-1" onClick={() => resendInvite(inv.id)}>Resend</button>
                        )}
                        {inv.status === "pending" && (
                          <button className="btn-secondary text-xs px-2 py-1 text-red-600" onClick={() => revokeInvite(inv.id)}>Revoke</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {invitations.length === 0 && <tr><td colSpan={7} className="text-center text-muted py-8">No invitations yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="p-5 border-b border-border">
            <h2 className="font-semibold text-ink">All members</h2>
          </div>
          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead><tr><th>Name</th><th>Email / Phone</th><th>Roles</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar name={u.full_name} src={u.avatar_url} size={36} />
                        <div>
                          <p className="font-medium text-ink">{u.full_name}</p>
                          <p className="text-xs text-muted">{u.id.slice(0, 8)}</p>
                        </div>
                      </div>
                    </td>
                    <td className="text-muted">
                      <div>{u.email}</div>
                      {u.phone_number && <div className="text-xs">{u.phone_number}</div>}
                    </td>
                    <td><div className="flex flex-wrap gap-1">{u.roles?.map((r: string) => <span key={r} className="badge-gray">{r}</span>)}</div></td>
                    <td>
                      <div className="flex flex-col gap-1">
                        <span className={`badge ${u.is_approved ? "badge-green" : "badge-yellow"}`}>{u.is_approved ? "Approved" : "Pending"}</span>
                        <span className={`badge ${u.is_active ? "badge-green" : "badge-red"}`}>{u.is_active ? "Active" : "Inactive"}</span>
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        {!u.is_approved && <button className="btn-primary text-xs px-2 py-1" onClick={() => updateUser(u.id, { is_approved: true })}>Approve</button>}
                        {u.is_active ? (
                          <button className="btn-secondary text-xs px-2 py-1" onClick={() => updateUser(u.id, { is_active: false })}>Deactivate</button>
                        ) : (
                          <button className="btn-secondary text-xs px-2 py-1" onClick={() => updateUser(u.id, { is_active: true })}>Activate</button>
                        )}
                        <button className="btn-secondary text-xs px-2 py-1" onClick={() => updateUser(u.id, { roles: ["MEMBER"] })}>Set Member</button>
                        <button className="btn-secondary text-xs px-2 py-1" onClick={() => updateUser(u.id, { roles: ["ADMIN"] })}>Make Admin</button>
                        {u.avatar_url && (
                          <button className="btn-secondary text-xs px-2 py-1 text-red-600" onClick={async () => {
                            if (!confirm("Remove this user's profile picture?")) return;
                            setMsg(null);
                            try { await apiFetch(`/users/${u.id}/avatar`, { method: "DELETE" }); setMsg({ type: "ok", text: "Profile picture removed." }); loadUsers(); }
                            catch (e: any) { setMsg({ type: "err", text: e.message }); }
                          }}>Remove photo</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && <tr><td colSpan={5} className="text-center text-muted py-8">No users found.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
