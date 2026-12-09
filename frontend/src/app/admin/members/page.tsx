"use client";

import { useCallback, useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import { Avatar } from "@/components/ui/Avatar";
import { ConfirmDialog, ModalPanel } from "@/components/admin/ConfirmDialog";
import { useAuth } from "@/context/AuthContext";
import type { MemberInvitation, User, UserActivity, UserListResponse } from "@/lib/types";

const PAGE_SIZE = 10;

type Banner = { type: "ok" | "err"; text: string } | null;

export default function AdminMembersPage() {
  const { user: currentUser } = useAuth();
  const isSuperAdmin = !!currentUser?.roles?.includes("SUPER_ADMIN");

  // --- user management state ---
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [msg, setMsg] = useState<Banner>(null);
  const [allRoles, setAllRoles] = useState<string[]>([]);
  const [viewActivity, setViewActivity] = useState<UserActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({
    full_name: "", email: "", phone_number: "", department: "",
    is_active: true, is_approved: false, is_verified: false, roles: [] as string[],
  });
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deleteActivity, setDeleteActivity] = useState<UserActivity | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // --- invitations (existing) ---
  const [invitations, setInvitations] = useState<MemberInvitation[]>([]);
  const [inviteMsg, setInviteMsg] = useState<Banner>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", phone_number: "", role: "MEMBER", department: "" });
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
      if (search.trim()) params.set("q", search.trim());
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) params.set("status", statusFilter);
      const res = await apiFetch<UserListResponse>(`/users/admin?${params.toString()}`);
      setUsers(res.items);
      setTotal(res.total);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoadingUsers(false);
    }
  }, [page, search, roleFilter, statusFilter]);

  const loadInvites = () => apiFetch<MemberInvitation[]>("/users/invitations").then(setInvitations).catch(() => {});
  const load = () => { loadUsers(); loadInvites(); };

  useEffect(() => { load(); }, []); // invitations + initial users
  useEffect(() => {
    const t = setTimeout(loadUsers, 300); // debounced search/filter
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, roleFilter, statusFilter, page]);
  useEffect(() => {
    apiFetch<any[]>("/users/roles/all")
      .then((roles) => setAllRoles(roles.map((r) => r.name)))
      .catch(() => setAllRoles(["MEMBER", "ADMIN", "SUPER_ADMIN", "COORDINATOR", "REVIEWER", "MODERATOR"]));
  }, []);
  const applyFilter = (setter: (v: string) => void) => (v: string) => { setter(v); setPage(1); };

  const updateUser = async (id: string, data: any, okText = "User updated.") => {
    setMsg(null);
    try {
      await apiFetch(`/users/${id}`, { method: "PATCH", body: JSON.stringify(data) });
      setMsg({ type: "ok", text: okText });
      loadUsers();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const openView = async (u: User) => {
    setActivityLoading(true);
    setViewActivity(null);
    try {
      setViewActivity(await apiFetch<UserActivity>(`/users/${u.id}/activity`));
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally { setActivityLoading(false); }
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setEditForm({
      full_name: u.full_name, email: u.email, phone_number: u.phone_number || "",
      department: u.department || "", is_active: u.is_active,
      is_approved: u.is_approved, is_verified: u.is_verified, roles: [...(u.roles || [])],
    });
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editForm.full_name.trim()) { setMsg({ type: "err", text: "Full name is required." }); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(editForm.email.trim())) { setMsg({ type: "err", text: "Enter a valid email address." }); return; }
    setEditBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/users/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          full_name: editForm.full_name.trim(),
          email: editForm.email.trim(),
          phone_number: editForm.phone_number.trim() || null,
          department: editForm.department.trim() || null,
          is_active: editForm.is_active, is_approved: editForm.is_approved,
          is_verified: editForm.is_verified, roles: editForm.roles,
        }),
      });
      setMsg({ type: "ok", text: "User updated." });
      setEditing(null);
      loadUsers();
    } catch (err: any) {
      setMsg({ type: "err", text: err.message });
    } finally { setEditBusy(false); }
  };

  const openDelete = async (u: User) => {
    setDeleteTarget(u);
    setDeleteActivity(null);
    try {
      setDeleteActivity(await apiFetch<UserActivity>(`/users/${u.id}/activity`));
    } catch { /* counts are best-effort; dialog still explains preservation */ }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setMsg(null);
    try {
      const res = await apiFetch<any>(`/users/${deleteTarget.id}`, { method: "DELETE" });
      setMsg({ type: "ok", text: res.message || "User deleted." });
      setDeleteTarget(null);
      loadUsers();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally { setDeleteBusy(false); }
  };

  const restoreUser = async (u: User) => {
    setMsg(null);
    try {
      await apiFetch(`/users/${u.id}/restore`, { method: "POST" });
      setMsg({ type: "ok", text: `${u.full_name} restored.` });
      loadUsers();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  // --- invitations (unchanged behaviour) ---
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

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const isDeletedView = statusFilter === "deleted";

  return (
    <DashboardShell title="Members">
      <div className="space-y-6">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100 dark:bg-green-950/30 dark:text-green-300 dark:border-green-900/50" : "bg-red-50 text-red-700 border-red-100 dark:bg-red-950/30 dark:text-red-300 dark:border-red-900/50"}`}>{msg.text}</div>}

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
          <div className="p-5 border-b border-border space-y-4">
            <div>
              <h2 className="font-semibold text-ink">All users</h2>
              <p className="text-sm text-muted mt-1">Search by name, email or phone; filter by role and account status. Deletion is soft: submissions, grades and other records are preserved.</p>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="label">Search</label>
                <input className="input" value={search} onChange={e => applyFilter(setSearch)(e.target.value)} placeholder="Name, email or phone…" />
              </div>
              <div>
                <label className="label">Role</label>
                <select className="input" value={roleFilter} onChange={e => applyFilter(setRoleFilter)(e.target.value)}>
                  <option value="">All roles</option>
                  {allRoles.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Account status</label>
                <select className="input" value={statusFilter} onChange={e => applyFilter(setStatusFilter)(e.target.value)}>
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="pending">Pending approval</option>
                  <option value="approved">Approved</option>
                  <option value="verified">Verified</option>
                  <option value="deleted">Deleted (recoverable)</option>
                </select>
              </div>
            </div>
          </div>
          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead><tr><th>User</th><th>Contact</th><th>Roles</th><th>Status</th><th>Registered</th><th>Last login</th><th>Actions</th></tr></thead>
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
                      {u.department && <div className="text-xs">{u.department}</div>}
                    </td>
                    <td><div className="flex flex-wrap gap-1">{u.roles?.map((r: string) => <span key={r} className="badge-gray">{r}</span>)}</div></td>
                    <td>
                      <div className="flex flex-col gap-1 items-start">
                        <span className={`badge ${u.is_approved ? "badge-green" : "badge-yellow"}`}>{u.is_approved ? "Approved" : "Pending"}</span>
                        <span className={`badge ${u.is_active ? "badge-green" : "badge-red"}`}>{u.is_active ? "Active" : "Inactive"}</span>
                        {u.is_verified && <span className="badge-gray badge">Verified</span>}
                      </div>
                    </td>
                    <td className="text-muted text-xs whitespace-nowrap">{new Date(u.created_at).toLocaleDateString()}</td>
                    <td className="text-muted text-xs whitespace-nowrap">{u.last_login_at ? new Date(u.last_login_at).toLocaleString() : "—"}</td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <button className="btn-secondary text-xs px-2 py-1" onClick={() => openView(u)}>View</button>
                        {!isDeletedView && (
                          <>
                            {!u.is_approved && <button className="btn-primary text-xs px-2 py-1" onClick={() => updateUser(u.id, { is_approved: true }, "User approved.")}>Approve</button>}
                            <button className="btn-secondary text-xs px-2 py-1" onClick={() => openEdit(u)}>Edit</button>
                            {u.is_active ? (
                              <button className="btn-secondary text-xs px-2 py-1" onClick={() => updateUser(u.id, { is_active: false }, "Account deactivated.")}>Deactivate</button>
                            ) : (
                              <button className="btn-secondary text-xs px-2 py-1" onClick={() => updateUser(u.id, { is_active: true }, "Account reactivated.")}>Reactivate</button>
                            )}
                            {u.avatar_url && (
                              <button className="btn-secondary text-xs px-2 py-1 text-red-600" onClick={async () => {
                                if (!confirm("Remove this user's profile picture?")) return;
                                setMsg(null);
                                try { await apiFetch(`/users/${u.id}/avatar`, { method: "DELETE" }); setMsg({ type: "ok", text: "Profile picture removed." }); loadUsers(); }
                                catch (e: any) { setMsg({ type: "err", text: e.message }); }
                              }}>Remove photo</button>
                            )}
                            {isSuperAdmin && currentUser?.id !== u.id && (
                              <button className="btn-secondary text-xs px-2 py-1 text-red-600" onClick={() => openDelete(u)}>Delete</button>
                            )}
                          </>
                        )}
                        {isDeletedView && isSuperAdmin && (
                          <button className="btn-primary text-xs px-2 py-1" onClick={() => restoreUser(u)}>Restore</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {loadingUsers && <tr><td colSpan={7} className="text-center text-muted py-8">Loading users…</td></tr>}
                {!loadingUsers && users.length === 0 && <tr><td colSpan={7} className="text-center text-muted py-8">No users match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="p-4 border-t border-border flex items-center justify-between text-sm text-muted">
            <span>{total} user(s) · Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button className="btn-secondary text-xs px-2 py-1" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
              <button className="btn-secondary text-xs px-2 py-1" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</button>
            </div>
          </div>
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
      </div>

      {(activityLoading || viewActivity) && (
        <ModalPanel title="User profile & activity" onClose={() => setViewActivity(null)}>
          {activityLoading && <p className="text-sm text-muted">Loading…</p>}
          {viewActivity && (
            <div className="space-y-4 text-sm">
              <div className="flex items-center gap-3">
                <Avatar name={viewActivity.user.full_name} src={viewActivity.user.avatar_url} size={48} />
                <div>
                  <p className="font-semibold text-ink">{viewActivity.user.full_name}</p>
                  <p className="text-muted">{viewActivity.user.email}</p>
                  <p className="text-xs text-muted">Registered {new Date(viewActivity.user.created_at).toLocaleString()}</p>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-3">
                <div className="card-pad !p-3"><dt className="text-xs text-muted">Phone</dt><dd className="text-ink mt-1">{viewActivity.user.phone_number || "—"}</dd></div>
                <div className="card-pad !p-3"><dt className="text-xs text-muted">Department</dt><dd className="text-ink mt-1">{viewActivity.user.department || "—"}</dd></div>
                <div className="card-pad !p-3"><dt className="text-xs text-muted">Roles</dt><dd className="text-ink mt-1">{viewActivity.user.roles.join(", ") || "—"}</dd></div>
                <div className="card-pad !p-3"><dt className="text-xs text-muted">Last login</dt><dd className="text-ink mt-1">{viewActivity.user.last_login_at ? new Date(viewActivity.user.last_login_at).toLocaleString() : "—"}</dd></div>
                <div className="card-pad !p-3"><dt className="text-xs text-muted">Submissions</dt><dd className="text-ink mt-1">{viewActivity.counts.submissions ?? 0} ({viewActivity.counts.submitted_submissions ?? 0} submitted)</dd></div>
                <div className="card-pad !p-3"><dt className="text-xs text-muted">Activity</dt><dd className="text-ink mt-1">{viewActivity.counts.questions ?? 0} questions · {viewActivity.counts.attendance_records ?? 0} attendance · {viewActivity.counts.reviews_given ?? 0} reviews given</dd></div>
              </dl>
              {viewActivity.recent_admin_actions.length > 0 && (
                <div>
                  <p className="font-medium text-ink mb-1">Recent admin actions by this user</p>
                  <ul className="space-y-1 text-xs text-muted">
                    {viewActivity.recent_admin_actions.map((a) => (
                      <li key={a.id}>{a.action} — {new Date(a.created_at).toLocaleString()}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </ModalPanel>
      )}

      {editing && (
        <ModalPanel title={`Edit user — ${editing.full_name}`} onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-4 text-sm">
            <div><label className="label">Full name</label><input className="input" value={editForm.full_name} onChange={e => setEditForm({ ...editForm, full_name: e.target.value })} required /></div>
            <div><label className="label">Email</label><input className="input" type="email" value={editForm.email} onChange={e => setEditForm({ ...editForm, email: e.target.value })} required /></div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><label className="label">Phone</label><input className="input" value={editForm.phone_number} onChange={e => setEditForm({ ...editForm, phone_number: e.target.value })} placeholder="+255…" /></div>
              <div><label className="label">Department</label><input className="input" value={editForm.department} onChange={e => setEditForm({ ...editForm, department: e.target.value })} /></div>
            </div>
            <div>
              <label className="label">Roles</label>
              <div className="flex flex-wrap gap-3">
                {allRoles.map((r) => (
                  <label key={r} className="flex items-center gap-1 text-ink">
                    <input type="checkbox" checked={editForm.roles.includes(r)}
                      onChange={e => setEditForm({ ...editForm, roles: e.target.checked ? [...editForm.roles, r] : editForm.roles.filter((x) => x !== r) })} />
                    {r}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-1 text-ink"><input type="checkbox" checked={editForm.is_active} onChange={e => setEditForm({ ...editForm, is_active: e.target.checked })} /> Active</label>
              <label className="flex items-center gap-1 text-ink"><input type="checkbox" checked={editForm.is_approved} onChange={e => setEditForm({ ...editForm, is_approved: e.target.checked })} /> Approved</label>
              <label className="flex items-center gap-1 text-ink"><input type="checkbox" checked={editForm.is_verified} onChange={e => setEditForm({ ...editForm, is_verified: e.target.checked })} /> Verified</label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={editBusy}>{editBusy ? "Saving…" : "Save changes"}</button>
            </div>
          </form>
        </ModalPanel>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Delete user — ${deleteTarget.full_name}?`}
          danger
          confirmLabel="Delete user"
          busy={deleteBusy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        >
          <p><span className="text-ink font-medium">{deleteTarget.full_name}</span> ({deleteTarget.email}) will lose access immediately.</p>
          {deleteActivity ? (
            <p>
              Preserved records: {deleteActivity.counts.submissions ?? 0} submission(s), {deleteActivity.counts.submission_files ?? 0} file(s), {deleteActivity.counts.questions ?? 0} question(s), {deleteActivity.counts.attendance_records ?? 0} attendance record(s). These stay in the database and remain attached to the (now deleted) account history.
            </p>
          ) : (
            <p>Loading record counts…</p>
          )}
          <p className="text-red-600 dark:text-red-400">This is a soft delete: the account can be restored by a Super Admin (Deleted filter above). Shared records are never cascade-deleted.</p>
        </ConfirmDialog>
      )}
    </DashboardShell>
  );
}
