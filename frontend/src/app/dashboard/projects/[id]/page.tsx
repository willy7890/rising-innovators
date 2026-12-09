"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { Project, User } from "@/lib/types";
import { Github } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [repos, setRepos] = useState<any[]>([]);
  const [issues, setIssues] = useState<any[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [inviteUserId, setInviteUserId] = useState("");
  const [inviteRole, setInviteRole] = useState("developer");
  const [repoName, setRepoName] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [issueTitle, setIssueTitle] = useState("");
  const [issueDesc, setIssueDesc] = useState("");

  const load = async () => {
    try {
      const [p, m, r, i] = await Promise.all([
        apiFetch<Project>(`/projects/${id}`),
        apiFetch<any[]>(`/projects/${id}/members`),
        apiFetch<any[]>(`/projects/${id}/repositories`),
        apiFetch<any[]>(`/projects/${id}/issues`),
      ]);
      setProject(p); setMembers(m); setRepos(r); setIssues(i);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  };

  useEffect(() => { if (id) { load(); apiFetch<User[]>("/users").then(setUsers).catch(() => {}); } }, [id]);

  const invite = async () => {
    if (!inviteUserId) return;
    setMsg(null);
    try {
      await apiFetch(`/projects/${id}/invitations`, { method: "POST", body: JSON.stringify({ invited_user_id: inviteUserId, role: inviteRole }) });
      setMsg({ type: "ok", text: "Invitation sent." });
      setInviteUserId("");
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const addRepo = async () => {
    if (!repoName || !repoUrl) return;
    setMsg(null);
    try {
      await apiFetch(`/projects/${id}/repositories?name=${encodeURIComponent(repoName)}&repo_url=${encodeURIComponent(repoUrl)}`, { method: "POST" });
      setRepoName(""); setRepoUrl("");
      setMsg({ type: "ok", text: "Repository linked." });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const addIssue = async () => {
    if (!issueTitle) return;
    setMsg(null);
    try {
      await apiFetch(`/projects/${id}/issues?title=${encodeURIComponent(issueTitle)}&description=${encodeURIComponent(issueDesc)}`, { method: "POST" });
      setIssueTitle(""); setIssueDesc("");
      setMsg({ type: "ok", text: "Issue created." });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  const archiveProject = async () => {
    if (!confirm("Archive this project?")) return;
    try {
      await apiFetch(`/projects/${id}`, { method: "DELETE" });
      window.location.href = "/dashboard/projects";
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  return (
    <DashboardShell title={project?.name || "Project"} action={project ? <button className="btn-secondary" onClick={archiveProject}>Archive project</button> : undefined}>
      {!project ? <div className="text-muted">Loading project...</div> : (
        <div className="space-y-6">
          {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}

          <div className="card-pad">
            <div className="flex flex-wrap gap-2 mb-3">
              <span className="badge-gray">{project.visibility}</span>
              <span className="badge-gray">{project.status}</span>
              {project.category && <span className="badge-gray">{project.category}</span>}
            </div>
            <p className="text-muted">{project.description || "No description provided."}</p>
            {project.tech_stack && <p className="text-sm text-muted mt-3"><span className="font-medium text-ink">Tech stack:</span> {project.tech_stack}</p>}
            {project.github_repo_url && <a href={project.github_repo_url} target="_blank" className="inline-flex items-center gap-2 text-primary hover:underline mt-3 text-sm"><Github size={16} /> {project.github_repo_url}</a>}
            {project.documentation && (
              <div className="mt-4">
                <h3 className="font-medium text-ink mb-2">Documentation</h3>
                <div className="text-sm text-muted whitespace-pre-wrap bg-bg border border-border rounded-lg p-4">{project.documentation}</div>
              </div>
            )}
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="card">
              <div className="p-5 border-b border-border"><h2 className="font-semibold text-ink">Members</h2></div>
              <div className="p-4 space-y-3">
                {members.map((m) => {
                  const u = users.find(x => x.id === m.user_id);
                  return (
                  <div key={m.id} className="flex items-center justify-between text-sm border border-border rounded-lg p-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={m.name} src={u?.avatar_url} size={32} />
                      <div><p className="font-medium text-ink">{m.name}</p><p className="text-muted text-xs">{m.email}</p></div>
                    </div>
                    <span className="badge-gray">{m.role}</span>
                  </div>
                );})}
                {members.length === 0 && <p className="text-sm text-muted">No members found.</p>}
                <div className="pt-2 border-t border-border space-y-2">
                  <p className="text-sm font-medium text-ink">Invite member</p>
                  <select className="input" value={inviteUserId} onChange={(e) => setInviteUserId(e.target.value)}>
                    <option value="">Select user...</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{u.full_name} ({u.email})</option>)}
                  </select>
                  <select className="input" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                    <option value="developer">Developer</option>
                    <option value="maintainer">Maintainer</option>
                    <option value="reviewer">Reviewer</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button className="btn-primary" onClick={invite}>Send invite</button>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="p-5 border-b border-border"><h2 className="font-semibold text-ink">Repositories</h2></div>
              <div className="p-4 space-y-3">
                {repos.map((r) => (
                  <div key={r.id} className="border border-border rounded-lg p-3 text-sm">
                    <p className="font-medium text-ink">{r.name}</p>
                    <a href={r.repo_url} target="_blank" className="text-primary hover:underline break-all">{r.repo_url}</a>
                  </div>
                ))}
                {repos.length === 0 && <p className="text-sm text-muted">No repositories linked.</p>}
                <div className="pt-2 border-t border-border space-y-2">
                  <p className="text-sm font-medium text-ink">Link repository</p>
                  <input className="input" placeholder="Repository name" value={repoName} onChange={(e) => setRepoName(e.target.value)} />
                  <input className="input" placeholder="https://github.com/..." value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
                  <button className="btn-primary" onClick={addRepo}>Add repository</button>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="p-5 border-b border-border"><h2 className="font-semibold text-ink">Issues / Tasks</h2></div>
            <div className="p-4 space-y-3">
              {issues.map((i) => (
                <div key={i.id} className="border border-border rounded-lg p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-ink text-sm">{i.title}</p>
                    <span className="badge-gray">{i.status}</span>
                  </div>
                  {i.description && <p className="text-sm text-muted mt-1">{i.description}</p>}
                </div>
              ))}
              {issues.length === 0 && <p className="text-sm text-muted">No issues yet.</p>}
              <div className="pt-2 border-t border-border space-y-2">
                <p className="text-sm font-medium text-ink">Create issue</p>
                <input className="input" placeholder="Issue title" value={issueTitle} onChange={(e) => setIssueTitle(e.target.value)} />
                <textarea className="input min-h-[80px]" placeholder="Description (optional)" value={issueDesc} onChange={(e) => setIssueDesc(e.target.value)} />
                <button className="btn-primary" onClick={addIssue}>Create issue</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
