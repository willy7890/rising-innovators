"use client";
import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import type { Session } from "@/lib/types";

export default function SessionsPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  useEffect(() => { apiFetch<Session[]>("/attendance/sessions").then(setSessions).catch(() => {}); }, []);
  return (
    <DashboardShell title="Sessions">
      <div className="card">
        <div className="p-5 border-b border-border">
          <p className="text-sm text-muted">Upcoming and past community sessions. Open a session to check in from the Attendance page.</p>
        </div>
        <div className="divide-y divide-border">
          {sessions.length === 0 ? <div className="p-6 text-sm text-muted">No sessions scheduled.</div> :
            sessions.map((s) => (
              <div key={s.id} className="p-5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-medium text-ink">{s.title}</h3>
                  <span className={`badge ${s.is_open ? "badge-green" : "badge-gray"}`}>{s.is_open ? "Open for check-in" : "Closed"}</span>
                  <span className="badge-gray">{s.session_type}</span>
                </div>
                <p className="text-sm text-muted mt-1">{s.description || "No description"}</p>
                <p className="text-xs text-muted mt-2">{new Date(s.start_time).toLocaleString()} — {new Date(s.end_time).toLocaleString()} {s.location_name ? `· ${s.location_name}` : ""}</p>
              </div>
            ))}
        </div>
      </div>
    </DashboardShell>
  );
}
