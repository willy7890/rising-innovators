"use client";
import { useState } from "react";
import { apiFetch } from "@/lib/api";
import type { Conversation, User } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";
import { X, Search, Camera } from "lucide-react";

type Props = { open: boolean; users: User[]; currentUserId?: string; onClose: () => void; onCreated: (c: Conversation) => void };

export function GroupCreateModal({ open, users, currentUserId, onClose, onCreated }: Props) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [picFile, setPicFile] = useState<File | null>(null);
  const [picPreview, setPicPreview] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;
  const others = users.filter(u => u.id !== currentUserId);
  const filtered = others.filter(u => !query || u.full_name.toLowerCase().includes(query.toLowerCase()) || u.email.toLowerCase().includes(query.toLowerCase()));
  const toggle = (id: string) => setSelectedIds(prev => prev.includes(id) ? prev.filter(x=>x!==id) : [...prev, id]);

  const create = async () => {
    setErr(null);
    if (!name.trim()) { setErr("Group name is required (Step 1)."); setStep(1); return; }
    if (selectedIds.length === 0) { setErr("Select at least one member (Step 2)."); setStep(2); return; }
    setBusy(true);
    try {
      let avatarUrl: string | undefined;
      if (picFile) {
        const fd = new FormData(); fd.append("file", picFile);
        const meta = await apiFetch<any>("/files/upload?folder=groups", { method: "POST", body: fd });
        avatarUrl = meta.file_path;
      }
      const conv = await apiFetch<Conversation>("/messages/conversations", { method: "POST",
        body: JSON.stringify({ type: "group", title: name.trim(), description: desc.trim() || null, group_avatar_url: avatarUrl || null, member_ids: selectedIds }) });
      onCreated(conv);
      setStep(1); setName(""); setDesc(""); setPicFile(null); setPicPreview(null); setSelectedIds([]); setQuery("");
    } catch (e:any) { setErr(e.message || "Failed to create group."); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[85] bg-black/60 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-label="Create group">
      <div className="bg-surface dark:bg-neutral-900 w-full max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border dark:border-neutral-800">
          <div>
            <h2 className="font-semibold text-ink dark:text-white">New group</h2>
            <p className="text-xs text-muted">Step {step} of 2 — {step === 1 ? "Group information" : "Select members"}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-muted hover:text-ink dark:text-neutral-300" aria-label="Close"><X size={20}/></button>
        </div>
        <div className="flex gap-1 px-4 pt-3">
          {[1,2].map(i => <span key={i} className={`h-1.5 flex-1 rounded-full ${step >= i ? "bg-primary" : "bg-gray-200 dark:bg-neutral-700"}`}/>)}
        </div>
        {err && <p className="mx-4 mt-3 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-100 rounded-lg px-3 py-2">{err}</p>}

        <div className="overflow-y-auto px-4 py-4 flex-1">
          {step === 1 ? (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <label className="relative cursor-pointer shrink-0">
                  {picPreview
                    ? <img src={picPreview} alt="Group" className="w-20 h-20 rounded-full object-cover"/>
                    : <span className="w-20 h-20 rounded-full bg-primary-light dark:bg-primary/20 text-primary flex items-center justify-center"><Camera size={24}/></span>}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 5*1024*1024) { setErr("Group picture must be 5MB or smaller."); return; } setPicFile(f); setPicPreview(URL.createObjectURL(f)); }} />
                </label>
                <div>
                  <p className="text-sm font-medium text-ink dark:text-white">Group profile picture</p>
                  <p className="text-xs text-muted">Optional · JPG, PNG or WEBP up to 5MB. Tap the circle to upload.</p>
                </div>
              </div>
              <div><label className="label">Group name *</label><input className="input dark:bg-neutral-800 dark:text-white" value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Backend Development" /></div>
              <div><label className="label">Description (optional)</label><textarea className="input dark:bg-neutral-800 dark:text-white" rows={3} value={desc} onChange={e=>setDesc(e.target.value)} placeholder="What is this group for?" /></div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"/><input className="input pl-9 dark:bg-neutral-800 dark:text-white" placeholder="Search members" value={query} onChange={e=>setQuery(e.target.value)} /></div>
              {selectedIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {others.filter(u=>selectedIds.includes(u.id)).map(u=>(
                    <span key={u.id} className="badge-green inline-flex items-center gap-1 !py-1 !px-2">{u.full_name}
                      <button onClick={()=>toggle(u.id)} aria-label={`Remove ${u.full_name}`}><X size={12}/></button></span>))}
                </div>)}
              <div className="divide-y divide-border dark:divide-neutral-800 -mx-1">
                {filtered.map(u => {
                  const on = selectedIds.includes(u.id);
                  return (
                    <button key={u.id} onClick={()=>toggle(u.id)} className="w-full flex items-center gap-3 py-2.5 px-1 text-left hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/5 rounded-lg">
                      <Avatar name={u.full_name} src={u.avatar_url} size={40}/>
                      <span className="flex-1 min-w-0"><span className="block text-sm font-medium text-ink dark:text-white truncate">{u.full_name}</span><span className="block text-xs text-muted truncate">{u.roles?.join(", ") || "Member"} · {u.email}</span></span>
                      <span className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs ${on?"bg-primary border-primary text-white":"border-border text-transparent dark:border-neutral-600"}`}>✓</span>
                    </button>);})}
                {filtered.length === 0 && <p className="text-sm text-muted py-4">No members match your search.</p>}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-between px-4 py-3 border-t border-border dark:border-neutral-800">
          {step === 1
            ? <><span/><button className="btn-primary" onClick={() => { if (!name.trim()) { setErr("Group name is required."); return; } setErr(null); setStep(2); }}>Continue</button></>
            : <><button className="btn-secondary" onClick={() => setStep(1)}>Back</button>
               <button className="btn-primary" onClick={create} disabled={busy}>{busy ? "Creating…" : `Create group (${selectedIds.length})`}</button></>}
        </div>
      </div>
    </div>
  );
}
