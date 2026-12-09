"use client";

import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { Assignment } from "@/lib/types";

export default function AdminAssignmentsPage() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [form, setForm] = useState({ title: "", description: "", instructions: "", due_date: "", max_score: "100", priority: "medium", status: "published", target_type: "all" });

  const load = () => apiFetch<Assignment[]>("/assignments").then(setAssignments).catch((e) => setMsg({ type: "err", text: e.message }));
  useEffect(() => { load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch("/assignments", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          max_score: Number(form.max_score || 100),
          due_date: form.due_date ? new Date(form.due_date).toISOString() : null,
          criteria: [],
        }),
      });
      setMsg({ type: "ok", text: "Assignment created and members notified." });
      setForm({ title: "", description: "", instructions: "", due_date: "", max_score: "100", priority: "medium", status: "published", target_type: "all" });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  return (
    <DashboardShell title="Manage Assignments">
      <div className="space-y-6">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}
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
          </div>
          <button className="btn-primary" type="submit">Create assignment</button>
        </form>

        <div className="card">
          <div className="p-5 border-b border-border"><h2 className="font-semibold text-ink">All assignments</h2></div>
          <div className="divide-y divide-border">
            {assignments.map(a => (
              <div key={a.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-ink">{a.title}</p>
                  <p className="text-xs text-muted mt-1">{a.status} · {a.priority} · max {a.max_score} {a.due_date ? `· due ${new Date(a.due_date).toLocaleString()}` : ""}</p>
                </div>
                <span className="badge-gray">{a.id.slice(0, 8)}</span>
              </div>
            ))}
            {assignments.length === 0 && <div className="p-6 text-sm text-muted">No assignments yet.</div>}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
