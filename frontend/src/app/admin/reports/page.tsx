"use client";
import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";

export default function AdminReportsPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  useEffect(() => {
    apiFetch("/admin/audit-logs").then(setLogs).catch(() => {});
    apiFetch("/admin/stats").then(setStats).catch(() => {});
  }, []);
  return (
    <DashboardShell title="Reports & Audit">
      <div className="space-y-6">
        {stats && (
          <div className="card-pad">
            <h2 className="font-semibold text-ink mb-3">Platform summary</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              {Object.entries(stats).map(([k, v]) => (
                <div key={k} className="p-3 bg-bg rounded-lg border border-border">
                  <p className="text-muted capitalize">{k.replace(/_/g, " ")}</p>
                  <p className="text-xl font-semibold text-ink mt-1">{String(v)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="card">
          <div className="p-5 border-b border-border"><h2 className="font-semibold text-ink">Audit Logs</h2></div>
          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead><tr><th>Time</th><th>Action</th><th>Resource</th><th>Actor</th><th>Details</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="text-muted text-xs whitespace-nowrap">{new Date(l.created_at).toLocaleString()}</td>
                    <td className="font-medium text-ink">{l.action}</td>
                    <td className="text-muted">{l.resource_type}{l.resource_id ? ` (${l.resource_id.slice(0,8)})` : ""}</td>
                    <td className="text-muted font-mono text-xs">{l.actor_id?.slice(0,8) || "—"}</td>
                    <td className="text-muted text-xs max-w-xs truncate">{l.details || "—"}</td>
                  </tr>
                ))}
                {logs.length === 0 && <tr><td colSpan={5} className="text-center text-muted py-8">No audit logs yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
