"use client";
import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";

export default function InvitationsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => apiFetch<any[]>("/projects/invitations/my").then(setItems).catch(() => {});
  useEffect(() => { load(); }, []);
  const act = async (id: string, action: "accept" | "decline") => {
    try {
      await apiFetch(`/projects/invitations/${id}/${action}`, { method: "POST" });
      setMsg(`Invitation ${action}ed.`);
      load();
    } catch (e: any) { setMsg(e.message); }
  };
  return (
    <DashboardShell title="Project Invitations">
      <div className="space-y-4">
        {msg && <div className="p-3 rounded-lg bg-green-50 text-green-700 text-sm border border-green-100">{msg}</div>}
        <div className="card">
          <div className="divide-y divide-border">
            {items.map((inv) => (
              <div key={inv.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-ink">Project invite ({inv.role})</p>
                  <p className="text-sm text-muted">Project: {inv.project_id.slice(0,8)} · Status: {inv.status}</p>
                  {inv.message && <p className="text-sm text-muted mt-1">{inv.message}</p>}
                </div>
                {inv.status === "pending" && (
                  <div className="flex gap-2">
                    <button className="btn-primary text-xs" onClick={() => act(inv.id, "accept")}>Accept</button>
                    <button className="btn-secondary text-xs" onClick={() => act(inv.id, "decline")}>Decline</button>
                  </div>
                )}
              </div>
            ))}
            {items.length === 0 && <div className="p-6 text-sm text-muted">No invitations.</div>}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
