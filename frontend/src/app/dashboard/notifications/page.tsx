"use client";
import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { Notification } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import type { UnreadSummary } from "@/lib/types";

type Prefs = { popup_enabled: boolean; sound_enabled: boolean; show_previews: boolean; categories: string[] | null };
const CATS = ["message","announcement","assignment","review","attendance","invitation","answer","submission"];

export default function NotificationsPage() {
  const { user } = useAuth();
  const isAdmin = user?.roles?.some(r=>["ADMIN","SUPER_ADMIN","COORDINATOR"].includes(r));
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"all"|"unread"|"read">("all");
  const [prefs, setPrefs] = useState<Prefs>({ popup_enabled: true, sound_enabled: false, show_previews: true, categories: null });
  const [ann, setAnn] = useState({ title: "", message: "", target: "all", role: "MEMBER" });
  const [annMsg, setAnnMsg] = useState<string|null>(null);
  const [msgUnread, setMsgUnread] = useState<UnreadSummary>({ total_unread: 0, conversations: [] });

  const load = async () => { setLoading(true); try { setItems(await apiFetch<Notification[]>("/notifications/")); } finally { setLoading(false); } };
  useEffect(() => { apiFetch<UnreadSummary>("/messages/unread-summary").then(setMsgUnread).catch(()=>{}); }, []);
  useEffect(() => { load(); apiFetch<Prefs>("/notifications/preferences").then(setPrefs).catch(()=>{}); }, []);
  const patchPrefs = async (patch: Partial<Prefs>) => { setPrefs(p=>({ ...p, ...patch })); try { const r = await apiFetch<Prefs>("/notifications/preferences", { method:"PATCH", body: JSON.stringify(patch) }); setPrefs(r); } catch {} };
  const markAll = async () => { await apiFetch("/notifications/read-all", { method: "POST" }); load(); };
  const markOne = async (id?: string) => { if(!id) return; await apiFetch(`/notifications/${id}/read`, { method: "POST" }); load(); };
  const del = async (id?: string) => { if(!id) return; await apiFetch(`/notifications/${id}`, { method: "DELETE" }); load(); };
  const sendAnn = async (e: React.FormEvent) => { e.preventDefault(); setAnnMsg(null); try { const r = await apiFetch<any>("/notifications/announcements", { method:"POST", body: JSON.stringify({ title: ann.title, message: ann.message, target: ann.target, role: ann.target==="role"?ann.role:undefined }) }); setAnnMsg(r.message); setAnn({title:"",message:"",target:"all",role:"MEMBER"}); } catch(err:any){ setAnnMsg(err.message); } };

  const shown = items.filter(n=> tab==="all" ? true : tab==="unread" ? !n.is_read : n.is_read);
  const counts: Record<string,number> = {}; items.filter(n=>!n.is_read).forEach(n=>{ counts[n.type]=(counts[n.type]||0)+1; });

  return (
    <DashboardShell title="Notifications" action={<button className="btn-secondary dark:bg-neutral-800 dark:text-white" onClick={markAll}>Mark all as read</button>}>
      <div className="space-y-6">
        <div className="card-pad dark:bg-neutral-900">
          <h2 className="font-semibold text-ink dark:text-white">Popup preferences</h2>
          <div className="mt-3 space-y-2 text-sm text-ink dark:text-white">
            <label className="flex gap-2 items-center"><input type="checkbox" checked={prefs.popup_enabled} onChange={e=>patchPrefs({popup_enabled:e.target.checked})} /> Visible popup notifications</label>
            <label className="flex gap-2 items-center"><input type="checkbox" checked={prefs.sound_enabled} onChange={e=>patchPrefs({sound_enabled:e.target.checked})} /> Notification sound</label>
            <label className="flex gap-2 items-center"><input type="checkbox" checked={prefs.show_previews} onChange={e=>patchPrefs({show_previews:e.target.checked})} /> Show message previews in popups</label>
            <div className="flex flex-wrap gap-2 pt-1">
              {CATS.map(c=>{ const on = !prefs.categories || prefs.categories.includes(c); return <button key={c} onClick={()=>{ const cur = prefs.categories ? [...prefs.categories] : [...CATS]; const next = on ? cur.filter(x=>x!==c) : [...cur,c]; patchPrefs({categories: next.length===CATS.length?null:next}); }} className={`badge ${on?"badge-green":"badge-gray"}`}>{c}{on?" ✓":""}</button>; })}
            </div>
          </div>
          {Object.keys(counts).length>0 && <p className="text-xs text-muted mt-3">Unread: {Object.entries(counts).map(([k,v])=>`${v} ${k}`).join(" · ")}</p>}
        </div>

        {isAdmin && (
          <form onSubmit={sendAnn} className="card-pad dark:bg-neutral-900 space-y-3">
            <h2 className="font-semibold text-ink dark:text-white">Send announcement</h2>
            {annMsg && <p className="text-sm text-muted">{annMsg}</p>}
            <input className="input dark:bg-neutral-800 dark:text-white" placeholder="Title" value={ann.title} onChange={e=>setAnn({...ann,title:e.target.value})} required />
            <textarea className="input dark:bg-neutral-800 dark:text-white" placeholder="Message" value={ann.message} onChange={e=>setAnn({...ann,message:e.target.value})} required />
            <div className="flex flex-wrap gap-2 items-end">
              <select className="input !w-48 dark:bg-neutral-800 dark:text-white" value={ann.target} onChange={e=>setAnn({...ann,target:e.target.value})}>
                <option value="all">All members</option><option value="role">By role</option>
              </select>
              {ann.target==="role" && <select className="input !w-48 dark:bg-neutral-800 dark:text-white" value={ann.role} onChange={e=>setAnn({...ann,role:e.target.value})}>
                {["MEMBER","COORDINATOR","MODERATOR","REVIEWER","ADMIN"].map(r=><option key={r}>{r}</option>)}
              </select>}
              <button className="btn-primary" type="submit">Send announcement</button>
            </div>
          </form>
        )}

        <div className="flex gap-2">
          {(["all","unread","read"] as const).map(t=><button key={t} onClick={()=>setTab(t)} className={tab===t?"btn-primary text-xs":"btn-secondary text-xs"}>{t}</button>)}
        </div>
        <div className="card dark:bg-neutral-900">
          <div className="divide-y divide-border dark:divide-neutral-800">
            {loading ? <div className="p-6 text-sm text-muted">Loading...</div> : shown.length===0 ? <div className="p-6 text-sm text-muted">No notifications.</div> :
              shown.map((n,i)=>{
                const convUnread = n.type === "message" ? msgUnread.conversations.find(c => c.conversation_id === n.conversation_id)?.unread_count : undefined;
                return (
                <div key={n.id||i} className={`p-4 flex items-start justify-between gap-4 ${!n.is_read?"bg-primary-light/20 dark:bg-primary/10":""}`}>
                  {n.type === "message" && <Avatar name={n.actor_name || "Member"} src={n.actor_avatar_url} size={36} className="shrink-0 mt-0.5" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {n.type === "message" && !n.is_read && <span className="text-[10px] font-bold tracking-widest text-primary uppercase">New Message</span>}
                      <p className="font-medium text-ink dark:text-white text-sm">{n.type === "message" && n.actor_name ? n.actor_name : n.title}</p>
                      <span className="badge-gray text-[10px]">{n.type}</span>
                      {!n.is_read && <span className="w-2 h-2 rounded-full bg-primary inline-block" aria-label="Unread" />}
                      {typeof convUnread === "number" && convUnread > 0 && <span className="bg-primary text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center">{convUnread > 99 ? "99+" : convUnread}</span>}
                    </div>
                    <p className="text-sm text-muted mt-1">{n.message}</p>
                    <div className="flex gap-3 mt-2 text-xs text-muted"><span>{new Date(n.created_at).toLocaleString()}</span>{n.link && <Link href={n.link} className="text-primary hover:underline font-medium" onClick={()=>markOne(n.id)}>{n.type === "message" ? "Open Conversation" : "Open"}</Link>}</div>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    {!n.is_read && <button className="text-xs text-primary hover:underline" onClick={()=>markOne(n.id)}>Mark read</button>}
                    <button className="text-xs text-red-600 hover:underline" onClick={()=>del(n.id)}>Delete</button>
                  </div>
                </div>); })}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
