"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch, fileUrl } from "@/lib/api";
import { ConfirmDialog, ModalPanel } from "@/components/admin/ConfirmDialog";
import { useAuth } from "@/context/AuthContext";
import type { Assignment, AssignmentFile, AssignmentHistoryItem, AssignmentImpact, AssignmentListResponse } from "@/lib/types";
import { ImagePlus, Loader2, Trash2, Upload, X } from "lucide-react";

const PAGE_SIZE = 10;
const STATUSES = ["", "draft", "published", "closed", "archived"] as const;
const ASSIGNMENT_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
const ASSIGNMENT_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

type Banner = { type: "ok" | "err"; text: string } | null;

const emptyForm = { title: "", description: "", instructions: "", category: "", attachment_url: "", due_date: "", max_score: "100", priority: "medium", status: "published", target_type: "all" };

function toLocalInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusBadge(status: string): string {
  if (status === "published") return "badge-green";
  if (status === "draft") return "badge-yellow";
  if (status === "closed") return "badge-gray";
  if (status === "archived") return "badge-red";
  return "badge-gray";
}

export default function AdminAssignmentsPage() {
  const { user: currentUser } = useAuth();
  const isSuperAdmin = !!currentUser?.roles?.includes("SUPER_ADMIN");

  const [msg, setMsg] = useState<Banner>(null);
  const [form, setForm] = useState(emptyForm);
  const [pendingImages, setPendingImages] = useState<File[]>([]);
  const [pendingPreviews, setPendingPreviews] = useState<string[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const createFileRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<Assignment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState<Assignment | null>(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editBusy, setEditBusy] = useState(false);
  const [editImages, setEditImages] = useState<AssignmentFile[]>([]);
  const [editUploading, setEditUploading] = useState(false);
  const editFileRef = useRef<HTMLInputElement>(null);
  const [impactWarning, setImpactWarning] = useState<{ assignment: Assignment; payload: any } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Assignment | null>(null);
  const [deleteImpact, setDeleteImpact] = useState<AssignmentImpact | null>(null);
  const [confirmTitle, setConfirmTitle] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [historyFor, setHistoryFor] = useState<Assignment | null>(null);
  const [history, setHistory] = useState<AssignmentHistoryItem[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("q", search.trim());
      const res = await apiFetch<AssignmentListResponse>(`/assignments/admin/list?${params.toString()}`);
      setItems(res.items);
      setTotal(res.total);
      setCounts(res.counts_by_status || {});
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally { setLoading(false); }
  }, [page, statusFilter, search]);

  useEffect(() => {
    // Honour ?status=archived deep-links from the Admin Overview cards.
    try {
      const s = new URLSearchParams(window.location.search).get("status");
      if (s && (STATUSES as readonly string[]).includes(s)) setStatusFilter(s);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const selectStatus = (s: string) => { setStatusFilter(s); setPage(1); };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setUploadingImages(false);
    try {
      const created = await apiFetch<Assignment>("/assignments", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          category: form.category.trim() || null,
          attachment_url: form.attachment_url.trim() || null,
          max_score: Number(form.max_score || 100),
          due_date: form.due_date ? new Date(form.due_date).toISOString() : null,
          criteria: [],
        }),
      });
      // Upload pending images (if any) after creation
      if (pendingImages.length > 0) {
        setUploadingImages(true);
        for (const f of pendingImages) {
          const fd = new FormData();
          fd.append("file", f);
          await apiFetch(`/assignments/${created.id}/files`, { method: "POST", body: fd });
        }
        setUploadingImages(false);
      }
      setMsg({ type: "ok", text: pendingImages.length > 0 ? "Assignment created with images and members notified." : "Assignment created and members notified." });
      setForm(emptyForm);
      clearPendingImages();
      load();
    } catch (e: any) {
      setUploadingImages(false);
      setMsg({ type: "err", text: e.message });
    }
  };

  const openEdit = (a: Assignment) => {
    setEditing(a);
    setEditForm({
      title: a.title, description: a.description || "", instructions: a.instructions || "",
      category: a.category || "", attachment_url: a.attachment_url || "",
      due_date: toLocalInput(a.due_date), max_score: String(a.max_score),
      priority: a.priority || "medium", status: a.status, target_type: a.target_type || "all",
    });
    setEditImages(a.files || []);
    setEditUploading(false);
  };

  const addPendingImages = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const accepted: File[] = [];
    const errs: string[] = [];
    Array.from(files).forEach((f) => {
      if (!f.type.startsWith("image/")) {
        errs.push(`"${f.name}" is not an image.`);
        return;
      }
      if (f.size > ASSIGNMENT_IMAGE_MAX_BYTES) {
        errs.push(`"${f.name}" exceeds 10MB.`);
        return;
      }
      accepted.push(f);
    });
    if (errs.length) setMsg({ type: "err", text: errs.join(" ") });
    if (!accepted.length) return;
    setPendingImages((prev) => [...prev, ...accepted]);
    setPendingPreviews((prev) => [...prev, ...accepted.map((f) => URL.createObjectURL(f))]);
  };

  const removePendingImage = (idx: number) => {
    setPendingPreviews((prev) => {
      const url = prev[idx];
      if (url) URL.revokeObjectURL(url);
      return prev.filter((_, i) => i !== idx);
    });
    setPendingImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const clearPendingImages = () => {
    pendingPreviews.forEach((u) => URL.revokeObjectURL(u));
    setPendingPreviews([]);
    setPendingImages([]);
    if (createFileRef.current) createFileRef.current.value = "";
  };

  const isMaterialChange = (a: Assignment, f: typeof editForm) => {
    const dueIso = f.due_date ? new Date(f.due_date).toISOString() : null;
    const baseDue = a.due_date ? new Date(a.due_date).toISOString() : null;
    return (
      f.title.trim() !== a.title ||
      f.description !== (a.description || "") ||
      f.instructions !== (a.instructions || "") ||
      f.category.trim() !== (a.category || "") ||
      f.attachment_url.trim() !== (a.attachment_url || "") ||
      dueIso !== baseDue ||
      Number(f.max_score || 100) !== a.max_score ||
      f.target_type !== (a.target_type || "all") ||
      (a.status === "published" && f.status !== "published")
    );
  };

  const doPatch = async (a: Assignment, payload: any, okText: string) => {
    setEditBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/assignments/${a.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      setMsg({ type: "ok", text: okText });
      setEditing(null);
      setImpactWarning(null);
      load();
      return true;
    } catch (e: any) {
      if (String(e.message || "").includes("already-submitted") || String(e.message || "").includes("already has")) {
        setImpactWarning({ assignment: a, payload });
      } else {
        setMsg({ type: "err", text: e.message });
      }
      return false;
    } finally { setEditBusy(false); }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editForm.title.trim()) { setMsg({ type: "err", text: "Title is required." }); return; }
    const maxScore = Number(editForm.max_score);
    if (!Number.isFinite(maxScore) || maxScore <= 0) { setMsg({ type: "err", text: "Maximum points must be greater than 0." }); return; }
    const payload = {
      title: editForm.title.trim(),
      description: editForm.description || null,
      instructions: editForm.instructions || null,
      category: editForm.category.trim() || null,
      attachment_url: editForm.attachment_url.trim() || null,
      due_date: editForm.due_date ? new Date(editForm.due_date).toISOString() : null,
      max_score: maxScore,
      priority: editForm.priority,
      status: editForm.status,
      target_type: editForm.target_type,
      acknowledge_impact: false,
    };
    if ((editing.submission_count ?? 0) > 0 && isMaterialChange(editing, editForm)) {
      setImpactWarning({ assignment: editing, payload });
      return;
    }
    await doPatch(editing, payload, "Assignment updated. Existing submissions and grades were preserved.");
  };

  const uploadEditImages = async (files: FileList | null) => {
    if (!editing || !files || files.length === 0) return;
    const accepted: File[] = [];
    Array.from(files).forEach((f) => {
      if (!f.type.startsWith("image/")) { setMsg({ type: "err", text: `"${f.name}" is not an image.` }); return; }
      if (f.size > ASSIGNMENT_IMAGE_MAX_BYTES) { setMsg({ type: "err", text: `"${f.name}" exceeds 10MB.` }); return; }
      accepted.push(f);
    });
    if (accepted.length === 0) return;
    setEditUploading(true);
    setMsg(null);
    try {
      for (const f of accepted) {
        const fd = new FormData();
        fd.append("file", f);
        const created = await apiFetch<AssignmentFile>(`/assignments/${editing.id}/files`, { method: "POST", body: fd });
        setEditImages((prev) => [...prev, created]);
      }
      setMsg({ type: "ok", text: "Image(s) uploaded." });
      load();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message || "Upload failed" });
    } finally {
      setEditUploading(false);
      if (editFileRef.current) editFileRef.current.value = "";
    }
  };

  const removeEditImage = async (fileId: string) => {
    if (!editing) return;
    setMsg(null);
    try {
      await apiFetch(`/assignments/${editing.id}/files/${fileId}`, { method: "DELETE" });
      setEditImages((prev) => prev.filter((f) => f.id !== fileId));
      setMsg({ type: "ok", text: "Image removed." });
      load();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message || "Could not remove image" });
    }
  };

  const quickStatus = async (a: Assignment, status: string) => {
    if (status === a.status) return;
    const payload = { status, acknowledge_impact: false };
    if ((a.submission_count ?? 0) > 0 && a.status === "published" && status !== "published") {
      setImpactWarning({ assignment: a, payload });
      return;
    }
    setMsg(null);
    try {
      await apiFetch(`/assignments/${a.id}/status`, { method: "POST", body: JSON.stringify(payload) });
      setMsg({ type: "ok", text: `Assignment marked ${status}.` });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const archiveAssignment = async (a: Assignment) => {
    setMsg(null);
    try {
      await apiFetch(`/assignments/${a.id}/archive`, { method: "POST" });
      setMsg({ type: "ok", text: `“${a.title}” archived. Submissions and grades are preserved; restore it any time from Archived.` });
      setDeleteTarget(null);
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const restoreAssignment = async (a: Assignment) => {
    setMsg(null);
    try {
      await apiFetch(`/assignments/${a.id}/restore`, { method: "POST" });
      setMsg({ type: "ok", text: `“${a.title}” restored to Published.` });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const openDelete = async (a: Assignment) => {
    setDeleteTarget(a);
    setDeleteImpact(null);
    setConfirmTitle("");
    try {
      setDeleteImpact(await apiFetch<AssignmentImpact>(`/assignments/${a.id}/impact`));
    } catch { /* fall back to row counts */ }
  };

  const permanentDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/assignments/${deleteTarget.id}/permanent-delete`, {
        method: "POST",
        body: JSON.stringify({ confirm_title: confirmTitle }),
      });
      setMsg({ type: "ok", text: `“${deleteTarget.title}” permanently deleted.` });
      setDeleteTarget(null);
      load();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally { setDeleteBusy(false); }
  };

  const openHistory = async (a: Assignment) => {
    setHistoryFor(a);
    setHistory([]);
    try {
      setHistory(await apiFetch<AssignmentHistoryItem[]>(`/assignments/${a.id}/history`));
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const prettyChanged = (raw?: string | null) => {
    if (!raw) return "—";
    try {
      const obj = JSON.parse(raw);
      return Object.entries(obj).map(([k, v]: any) => `${k}: ${Array.isArray(v) ? `${v[0] ?? "∅"} → ${v[1] ?? "∅"}` : v}`).join(" · ");
    } catch { return raw; }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const submissionsOf = (a: Assignment) => deleteImpact && deleteTarget?.id === a.id ? deleteImpact.submission_count : (a.submission_count ?? 0);

  return (
    <DashboardShell title="Manage Assignments">
      <div className="space-y-6">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100 dark:bg-green-950/30 dark:text-green-300 dark:border-green-900/50" : "bg-red-50 text-red-700 border-red-100 dark:bg-red-950/30 dark:text-red-300 dark:border-red-900/50"}`}>{msg.text}</div>}

        <form onSubmit={create} className="card-pad space-y-4">
          <h2 className="font-semibold text-ink">Create assignment</h2>
          <div><label className="label">Title</label><input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} required /></div>
          <div><label className="label">Description</label><textarea className="input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
          <div><label className="label">Instructions</label><textarea className="input min-h-[120px]" value={form.instructions} onChange={e => setForm({ ...form, instructions: e.target.value })} placeholder="What should members do? Include acceptance criteria..." /></div>
          <div className="grid md:grid-cols-3 gap-4">
            <div><label className="label">Due date</label><input type="datetime-local" className="input" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></div>
            <div><label className="label">Max score</label><input type="number" className="input" value={form.max_score} onChange={e => setForm({ ...form, max_score: e.target.value })} /></div>
            <div><label className="label">Priority</label>
              <select className="input" value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
              </select>
            </div>
            <div><label className="label">Category</label><input className="input" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="e.g. Coding" /></div>
            <div><label className="label">Status</label>
              <select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
                <option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option>
              </select>
            </div>
            <div><label className="label">Reference file URL (optional)</label><input className="input" value={form.attachment_url} onChange={e => setForm({ ...form, attachment_url: e.target.value })} placeholder="https://…" /></div>
          </div>

          {/* Admin assignment images (uploaded to cloud storage) */}
          <div className="border border-dashed border-border rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-ink font-medium">
              <ImagePlus size={18} /> Upload Assignment Images
            </div>
            <p className="text-xs text-muted">Upload one or more images (PNG/JPG/WEBP/GIF, up to 10MB each). Drag and drop or browse files. Images are stored permanently in cloud storage.</p>
            <div
              className="rounded-lg border-2 border-dashed border-border bg-black/[0.02] dark:bg-white/[0.02] p-6 text-center cursor-pointer hover:border-primary/50 transition-colors"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); addPendingImages(e.dataTransfer.files); }}
              onClick={() => createFileRef.current?.click()}
            >
              <input
                ref={createFileRef}
                type="file"
                multiple
                accept={ASSIGNMENT_IMAGE_ACCEPT}
                className="hidden"
                onChange={(e) => addPendingImages(e.target.files)}
              />
              <Upload size={22} className="mx-auto mb-2 text-primary" />
              <p className="text-sm font-medium text-ink">Drag images here or browse files</p>
              <p className="text-xs text-muted mt-1">Click to select from your computer</p>
            </div>
            {pendingPreviews.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {pendingPreviews.map((src, idx) => (
                  <div key={src} className="relative group rounded-lg overflow-hidden border border-border bg-bg">
                    <img src={src} alt={`Preview ${idx + 1}`} className="w-full h-32 object-cover" />
                    <button
                      type="button"
                      onClick={() => removePendingImage(idx)}
                      className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-1 hover:bg-black/80"
                      aria-label="Remove image"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {uploadingImages && (
              <p className="text-xs text-muted inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Uploading images…</p>
            )}
          </div>

          <button className="btn-primary" type="submit" disabled={uploadingImages}>{uploadingImages ? "Uploading…" : "Create assignment"}</button>
        </form>

        <div className="card">
          <div className="p-5 border-b border-border space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-semibold text-ink">All assignments</h2>
              <input className="input sm:max-w-xs" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search title, description, category…" />
            </div>
            <div className="flex flex-wrap gap-2">
              {STATUSES.map((s) => (
                <button
                  key={s || "all"}
                  type="button"
                  onClick={() => selectStatus(s)}
                  className={`${statusFilter === s ? "btn-primary" : "btn-secondary"} text-xs px-3 py-1.5`}
                >
                  {s === "" ? "All" : s[0].toUpperCase() + s.slice(1)}
                  {s !== "" && counts[s] != null ? ` (${counts[s]})` : ""}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead><tr><th>Assignment</th><th>Status</th><th>Due</th><th>Submissions / Files / Reviews</th><th>Actions</th></tr></thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <p className="font-medium text-ink">{a.title}</p>
                      <p className="text-xs text-muted mt-1">
                        {a.category ? `${a.category} · ` : ""}{a.priority} · max {a.max_score}
                        {a.updated_at ? ` · updated ${new Date(a.updated_at).toLocaleDateString()}` : ""}
                      </p>
                      {a.attachment_url && <a className="text-xs text-primary break-all" href={a.attachment_url} target="_blank" rel="noreferrer">reference file</a>}
                    </td>
                    <td>
                      <span className={`badge ${statusBadge(a.status)}`}>{a.status}</span>
                    </td>
                    <td className="text-muted text-xs whitespace-nowrap">{a.due_date ? new Date(a.due_date).toLocaleString() : "—"}</td>
                    <td className="text-muted text-xs whitespace-nowrap">
                      {a.submission_count ?? 0} / {a.attachment_count ?? 0}{(a.files?.length ?? 0) > 0 ? ` (+${a.files?.length} imgs)` : ""} / {a.review_count ?? 0}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2 items-center">
                        <button className="btn-secondary text-xs px-2 py-1" onClick={() => openEdit(a)}>Edit</button>
                        <button className="btn-secondary text-xs px-2 py-1" onClick={() => openHistory(a)}>History</button>
                        {a.status === "archived" ? (
                          <button className="btn-primary text-xs px-2 py-1" onClick={() => restoreAssignment(a)}>Restore</button>
                        ) : (
                          <button className="btn-secondary text-xs px-2 py-1" onClick={() => openDelete(a)}>Delete</button>
                        )}
                        <label className="sr-only" htmlFor={`status-${a.id}`}>Change status</label>
                        <select
                          id={`status-${a.id}`}
                          className="input !w-auto text-xs px-2 py-1"
                          value={a.status}
                          onChange={e => quickStatus(a, e.target.value)}
                        >
                          <option value="draft">Draft</option>
                          <option value="published">Published</option>
                          <option value="closed">Closed</option>
                          <option value="archived">Archived</option>
                        </select>
                      </div>
                    </td>
                  </tr>
                ))}
                {loading && <tr><td colSpan={5} className="text-center text-muted py-8">Loading assignments…</td></tr>}
                {!loading && items.length === 0 && <tr><td colSpan={5} className="text-center text-muted py-8">No assignments in this view.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="p-4 border-t border-border flex items-center justify-between text-sm text-muted">
            <span>{total} assignment(s) · Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button className="btn-secondary text-xs px-2 py-1" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
              <button className="btn-secondary text-xs px-2 py-1" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</button>
            </div>
          </div>
        </div>

        {statusFilter === "archived" && (
          <p className="text-sm text-muted">Archived assignments are hidden from members. Submissions, grades and feedback are preserved — use Restore to publish again.</p>
        )}
      </div>

      {editing && (
        <ModalPanel title={`Edit assignment — ${editing.title}`} wide onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-4 text-sm">
            <div><label className="label">Title</label><input className="input" value={editForm.title} onChange={e => setEditForm({ ...editForm, title: e.target.value })} required /></div>
            <div><label className="label">Description</label><textarea className="input" value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} /></div>
            <div><label className="label">Instructions</label><textarea className="input min-h-[120px]" value={editForm.instructions} onChange={e => setEditForm({ ...editForm, instructions: e.target.value })} /></div>
            <div className="grid md:grid-cols-3 gap-4">
              <div><label className="label">Category</label><input className="input" value={editForm.category} onChange={e => setEditForm({ ...editForm, category: e.target.value })} placeholder="e.g. Coding" /></div>
              <div><label className="label">Due date / deadline</label><input type="datetime-local" className="input" value={editForm.due_date} onChange={e => setEditForm({ ...editForm, due_date: e.target.value })} /></div>
              <div><label className="label">Maximum points</label><input type="number" className="input" value={editForm.max_score} onChange={e => setEditForm({ ...editForm, max_score: e.target.value })} /></div>
              <div><label className="label">Priority</label>
                <select className="input" value={editForm.priority} onChange={e => setEditForm({ ...editForm, priority: e.target.value })}>
                  <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                </select>
              </div>
              <div><label className="label">Status</label>
                <select className="input" value={editForm.status} onChange={e => setEditForm({ ...editForm, status: e.target.value })}>
                  <option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option><option value="archived">Archived</option>
                </select>
              </div>
              <div><label className="label">Visibility (target)</label>
                <select className="input" value={editForm.target_type} onChange={e => setEditForm({ ...editForm, target_type: e.target.value })}>
                  <option value="all">All members</option><option value="group">Group</option><option value="user">Specific user</option>
                </select>
              </div>
            </div>
            <div><label className="label">Attached resource / reference file URL</label><input className="input" value={editForm.attachment_url} onChange={e => setEditForm({ ...editForm, attachment_url: e.target.value })} placeholder="https://…" /></div>

            {/* Assignment images (edit) */}
            <div className="border border-dashed border-border rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-ink font-medium">
                <ImagePlus size={18} /> Assignment Images
              </div>
              <p className="text-xs text-muted">Add, replace, or remove images shown to members with this assignment. Images are stored permanently in cloud storage.</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1"
                  onClick={() => editFileRef.current?.click()}
                  disabled={editUploading}
                >
                  {editUploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Add images
                </button>
                <input
                  ref={editFileRef}
                  type="file"
                  multiple
                  accept={ASSIGNMENT_IMAGE_ACCEPT}
                  className="hidden"
                  onChange={(e) => uploadEditImages(e.target.files)}
                />
              </div>
              {editImages.length === 0 ? (
                <p className="text-xs text-muted">No images uploaded yet.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {editImages.map((img) => (
                    <div key={img.id} className="relative group rounded-lg overflow-hidden border border-border bg-bg">
                      <img
                        src={fileUrl(img.url || "")}
                        alt={img.file_name}
                        className="w-full h-32 object-cover"
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                      />
                      <div className="p-2 text-[11px] text-muted truncate" title={img.file_name}>{img.file_name}</div>
                      <button
                        type="button"
                        onClick={() => removeEditImage(img.id)}
                        className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-1 hover:bg-black/80"
                        aria-label="Remove image"
                        title="Remove image"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="text-xs text-muted">Editing never deletes student submissions, files, comments/feedback or grades. Review criteria stay unchanged so existing scores remain valid.</p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={editBusy || editUploading}>{editBusy ? "Saving…" : "Save changes"}</button>
            </div>
          </form>
        </ModalPanel>
      )}

      {impactWarning && (
        <ConfirmDialog
          title="This change affects submitted work"
          confirmLabel="Save anyway"
          busy={editBusy}
          onCancel={() => setImpactWarning(null)}
          onConfirm={() => doPatch(impactWarning.assignment, { ...impactWarning.payload, acknowledge_impact: true }, "Assignment updated. Members with submissions were notified.")}
        >
          <p>
            <span className="text-ink font-medium">“{impactWarning.assignment.title}”</span> already has{" "}
            <span className="text-ink font-medium">{impactWarning.assignment.submission_count ?? 0} submitted submission(s)</span>.
          </p>
          <p>Changing the title, instructions, deadline, maximum points or visibility may affect students who have already submitted. Their submissions, files and grades will be preserved, and affected members will be notified.</p>
          <p>Save anyway?</p>
        </ConfirmDialog>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Delete assignment — ${deleteTarget.title}?`}
          danger
          confirmLabel="Permanently delete"
          busy={deleteBusy}
          confirmDisabled={(deleteImpact ? !deleteImpact.can_permanent_delete : submissionsOf(deleteTarget) > 0) || confirmTitle.trim() !== deleteTarget.title}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={permanentDelete}
        >
          <p>Assignment: <span className="text-ink font-medium">{deleteTarget.title}</span></p>
          <p>
            Existing records: <span className="text-ink">{deleteImpact?.submission_count ?? deleteTarget.submission_count ?? 0} submission(s)</span>,{" "}
            <span className="text-ink">{deleteImpact?.attachment_count ?? deleteTarget.attachment_count ?? 0} submission file(s)</span>,{" "}
            <span className="text-ink">{deleteImpact?.review_count ?? deleteTarget.review_count ?? 0} review(s)/feedback record(s)</span>.
          </p>
          {deleteImpact ? <p>{deleteImpact.reason}</p> : <p>Loading impact…</p>}
          {(deleteImpact?.submission_count ?? 0) > 0 ? (
            <div className="space-y-2">
              <p className="text-red-600 dark:text-red-400">Permanent deletion is not available while submissions exist. Archive instead — it hides the assignment from members but preserves everything and can be restored.</p>
              <button type="button" className="btn-primary" disabled={deleteBusy} onClick={() => archiveAssignment(deleteTarget)}>
                Archive instead (recommended)
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-red-600 dark:text-red-400">Permanent deletion cannot be undone.{!isSuperAdmin ? " Only Super Admins can permanently delete." : ""} Type the assignment title exactly to confirm:</p>
              <input className="input" value={confirmTitle} onChange={e => setConfirmTitle(e.target.value)} placeholder={deleteTarget.title} />
            </div>
          )}
        </ConfirmDialog>
      )}

      {historyFor && (
        <ModalPanel title={`Edit history — ${historyFor.title}`} wide onClose={() => setHistoryFor(null)}>
          {history.length === 0 && <p className="text-sm text-muted">No recorded edits yet.</p>}
          <ul className="space-y-3 text-sm">
            {history.map((h) => (
              <li key={h.id} className="card-pad !p-3">
                <p className="text-ink font-medium">{h.action}{h.actor_name ? ` · by ${h.actor_name}` : ""}</p>
                <p className="text-xs text-muted mt-1">{new Date(h.created_at).toLocaleString()}</p>
                {h.summary && <p className="text-muted mt-1">{h.summary}</p>}
                <p className="text-xs text-muted mt-1 break-words">{prettyChanged(h.changed_fields)}</p>
              </li>
            ))}
          </ul>
        </ModalPanel>
      )}
    </DashboardShell>
  );
}
