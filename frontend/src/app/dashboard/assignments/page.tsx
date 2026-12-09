"use client";

import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import Link from "next/link";
import type { Assignment } from "@/lib/types";
import { Clock, ArrowRight } from "lucide-react";
import { BookOpen } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export default function AssignmentsPage() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Assignment[]>("/assignments").then(setAssignments).finally(() => setLoading(false));
  }, []);

  return (
    <DashboardShell title="Assignments">
      <div className="card">
        <div className="p-5 border-b border-border">
          <p className="text-sm text-muted">View your assignments, read instructions, and submit your work.</p>
        </div>
        <div className="divide-y divide-border">
          {loading ? <div className="p-6 text-sm text-muted">Loading...</div> :
            assignments.length === 0 ? <EmptyState icon={BookOpen} title="No assignments available" description="Published assignments will appear here. Check back soon or ask a coordinator." /> :
            assignments.map((a) => (
              <Link key={a.id} href={`/dashboard/assignments/${a.id}`} className="block p-5 hover:bg-black/5 dark:hover:bg-surface/10 transition-colors">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-medium text-ink">{a.title}</h3>
                      <span className={`badge ${a.priority === "high" ? "badge-red" : a.priority === "medium" ? "badge-yellow" : "badge-gray"}`}>{a.priority}</span>
                      <span className="badge-gray">{a.status}</span>
                    </div>
                    <p className="text-sm text-muted mt-1 line-clamp-2">{a.description || "No description provided."}</p>
                    <div className="mt-2 text-xs text-muted flex items-center gap-3">
                      {a.due_date && <span className="flex items-center gap-1"><Clock size={13} /> Due {new Date(a.due_date).toLocaleString()}</span>}
                      <span>Max score: {a.max_score}</span>
                    </div>
                  </div>
                  <ArrowRight size={18} className="text-muted shrink-0 mt-1" />
                </div>
              </Link>
            ))}
        </div>
      </div>
    </DashboardShell>
  );
}
