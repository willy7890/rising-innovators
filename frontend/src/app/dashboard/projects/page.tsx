"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { Project } from "@/lib/types";
import { EmptyState, CardSkeleton } from "@/components/ui/EmptyState";
import { Plus, Github, ArrowRight, FolderGit2, Search, Compass, Globe, Lock, Eye, Clock, X } from "lucide-react";

const STATUS_STYLES: Record<string, string> = {
  active: "badge-green", draft: "badge-yellow", archived: "badge-gray", completed: "badge-gray",
};

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [myProjects, setMyProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [form, setForm] = useState({ name: "", description: "", category: "", tech_stack: "", visibility: "public", status: "active", github_repo_url: "" });

  const load = async () => {
    setLoading(true);
    try {
      const [all, mine] = await Promise.all([apiFetch<Project[]>("/projects"), apiFetch<Project[]>("/projects?mine=true")]);
      setProjects(all); setMyProjects(mine);
    } catch (e:any) { setMsg({ type: "err", text: e.message || "Failed to load projects." }); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const categories = useMemo(() => Array.from(new Set([...projects, ...myProjects].map(p => p.category).filter(Boolean) as string[])), [projects, myProjects]);
  const match = (p: Project) => {
    const q = query.trim().toLowerCase();
    const inQuery = !q || [p.name, p.description, p.tech_stack, p.category].some(v => (v || "").toLowerCase().includes(q));
    const inCat = category === "all" || p.category === category;
    return inQuery && inCat;
  };
  const myFiltered = myProjects.filter(match);
  const discovered = projects.filter(p => !myProjects.some(m => m.id === p.id) && match(p));
  const filtering = query.trim() !== "" || category !== "all";

  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      await apiFetch("/projects", { method: "POST", body: JSON.stringify(form) });
      setMsg({ type: "ok", text: "Project created." });
      setForm({ name: "", description: "", category: "", tech_stack: "", visibility: "public", status: "active", github_repo_url: "" });
      setShowForm(false); await load();
    } catch (err:any) { setMsg({ type: "err", text: err.message }); }
  };

  return (
    <DashboardShell title="Projects" action={<button className="btn-primary shrink-0" onClick={() => setShowForm(v => !v)}><Plus size={16} /> {showForm ? "Close" : "New Project"}</button>}>
      <div className="space-y-8 max-w-none">
        {msg && <div className={`p-3.5 rounded-xl text-sm border flex justify-between gap-2 ${msg.type === "ok" ? "bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-300 border-green-100 dark:border-green-900" : "bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-100 dark:border-red-900"}`}><span>{msg.text}</span><button onClick={()=>setMsg(null)} aria-label="Dismiss"><X size={15}/></button></div>}

        {showForm && (
          <form onSubmit={create} className="card-pad space-y-4">
            <div>
              <h2 className="font-semibold text-ink text-lg">Create a project</h2>
              <p className="text-sm text-muted mt-0.5">Give your project a name and a short description so members can discover it.</p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div><label className="label">Project name *</label><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required placeholder="e.g. Attendance System" /></div>
              <div><label className="label">Category</label><input className="input" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="e.g. Web, AI, Mobile" /></div>
            </div>
            <div><label className="label">Description</label><textarea className="input min-h-[96px]" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="What are you building, and who is it for?" /></div>
            <div className="grid md:grid-cols-2 gap-4">
              <div><label className="label">Tech stack (comma-separated)</label><input className="input" value={form.tech_stack} onChange={e => setForm({ ...form, tech_stack: e.target.value })} placeholder="Next.js, FastAPI, PostgreSQL" /></div>
              <div><label className="label">GitHub repo URL</label><input className="input" value={form.github_repo_url} onChange={e => setForm({ ...form, github_repo_url: e.target.value })} placeholder="https://github.com/..." /></div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Visibility</label>
                <select className="input" value={form.visibility} onChange={e => setForm({ ...form, visibility: e.target.value })}>
                  <option value="public">Public — visible to all members</option>
                  <option value="private">Private — only collaborators</option>
                  <option value="unlisted">Unlisted — link only</option>
                </select>
              </div>
              <div>
                <label className="label">Status</label>
                <select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
                  <option value="active">Active</option><option value="draft">Draft</option><option value="archived">Archived</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 pt-1">
              <button className="btn-primary" type="submit"><Plus size={16}/> Create project</button>
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </form>
        )}

        {/* Search + filters */}
        <div className="flex flex-col xl:flex-row xl:items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none"/>
            <input className="input !pl-10 !py-2.5" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search projects by name, tech or description…" aria-label="Search projects" />
          </div>
          <div className="flex gap-1.5 flex-wrap items-center">
            <button onClick={()=>setCategory("all")} className={`px-3 py-1.5 rounded-full text-xs font-medium ${category==="all"?"bg-primary text-white":"bg-surface border border-border text-muted hover:text-ink"}`}>All categories</button>
            {categories.map(c => (
              <button key={c} onClick={()=>setCategory(category===c?"all":c)} className={`px-3 py-1.5 rounded-full text-xs font-medium ${category===c?"bg-primary text-white":"bg-surface border border-border text-muted hover:text-ink"}`}>{c}</button>
            ))}
            {filtering && <button onClick={()=>{setQuery(""); setCategory("all");}} className="text-xs text-primary hover:underline ml-1">Clear filters</button>}
          </div>
        </div>

        {/* My Projects */}
        <section aria-label="My projects">
          <div className="flex items-end justify-between gap-3 mb-3">
            <div>
              <h2 className="font-semibold text-ink text-lg">My Projects</h2>
              <p className="text-sm text-muted">{myProjects.length} project{myProjects.length===1?"":"s"} you own or collaborate on</p>
            </div>
          </div>
          {loading ? (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">{Array.from({length:4}).map((_,i)=><CardSkeleton key={i}/>)}</div>
          ) : myFiltered.length === 0 ? (
            <div className="card">
              {filtering && myProjects.length > 0 ? (
                <EmptyState icon={Search} title="No projects match your filters" description="Try a different search term or category." action={<button className="btn-secondary" onClick={()=>{setQuery(""); setCategory("all");}}>Clear filters</button>} />
              ) : (
                <EmptyState icon={FolderGit2} title="You haven't created or joined any projects yet"
                  description="Start something new, or find a team to collaborate with in Discover Projects below."
                  action={<button className="btn-primary" onClick={()=>setShowForm(true)}><Plus size={16}/> Create your first project</button>} />
              )}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {myFiltered.map(p => <ProjectCard key={p.id} p={p} />)}
            </div>
          )}
        </section>

        {/* Discover */}
        <section aria-label="Discover projects">
          <div className="mb-3">
            <h2 className="font-semibold text-ink text-lg">Discover Projects</h2>
            <p className="text-sm text-muted">Projects from other members you can explore and join</p>
          </div>
          {loading ? (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">{Array.from({length:4}).map((_,i)=><CardSkeleton key={i}/>)}</div>
          ) : discovered.length === 0 ? (
            <div className="card">
              <EmptyState icon={Compass} title={filtering ? "No projects match your filters" : "No discoverable projects yet"}
                description={filtering ? "Try a different search term or category." : "New public projects from other members will appear here as they are created."}
                action={filtering ? <button className="btn-secondary" onClick={()=>{setQuery(""); setCategory("all");}}>Clear filters</button> : <button className="btn-primary" onClick={()=>setShowForm(true)}><Plus size={16}/> Create the first project</button>} />
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {discovered.map(p => <ProjectCard key={p.id} p={p} />)}
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}

function ProjectCard({ p }: { p: Project }) {
  const techs = (p.tech_stack || "").split(",").map(s => s.trim()).filter(Boolean);
  const VisIcon = p.visibility === "private" ? Lock : p.visibility === "unlisted" ? Eye : Globe;
  return (
    <article className="card p-5 flex flex-col hover:shadow-card hover:border-primary/30 transition-all group">
      <div className="flex items-start gap-3">
        {p.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.logo_url} alt="" className="w-11 h-11 rounded-xl object-cover shrink-0" />
        ) : (
          <span className="w-11 h-11 rounded-xl bg-primary-light dark:bg-primary/15 text-primary font-bold flex items-center justify-center shrink-0 text-lg">{(p.name || "?").charAt(0).toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-ink truncate group-hover:text-primary transition-colors">{p.name}</h3>
          <p className="text-xs text-muted flex items-center gap-1 mt-0.5"><Clock size={12}/> Updated {new Date(p.created_at).toLocaleDateString()}</p>
        </div>
      </div>
      <p className="text-sm text-muted mt-3 line-clamp-3 flex-1">{p.description || "No description yet."}</p>
      <div className="flex flex-wrap gap-1.5 mt-3">
        <span className={`badge ${STATUS_STYLES[p.status] || "badge-gray"}`}>{p.status}</span>
        <span className="badge-gray inline-flex items-center gap-1"><VisIcon size={11}/> {p.visibility}</span>
        {p.category && <span className="badge-gray">{p.category}</span>}
      </div>
      {techs.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {techs.slice(0, 5).map(t => <span key={t} className="text-[11px] font-medium bg-black/5 dark:bg-white/10 text-ink rounded-md px-2 py-0.5">{t}</span>)}
          {techs.length > 5 && <span className="text-[11px] text-muted">+{techs.length - 5}</span>}
        </div>
      )}
      <div className="flex gap-2 mt-4 pt-4 border-t border-border">
        <Link href={`/dashboard/projects/${p.id}`} className="btn-primary text-xs flex-1 justify-center"><ArrowRight size={14}/> View project</Link>
        {p.github_repo_url && <a href={p.github_repo_url} target="_blank" rel="noreferrer" className="btn-secondary text-xs" aria-label={`GitHub repository for ${p.name}`}><Github size={14}/> Repo</a>}
      </div>
    </article>
  );
}
