"use client";

import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";
import Link from "next/link";
import { Users, CalendarCheck, BookOpen, FileText, FolderGit2, HelpCircle, Clock, UserX, Archive, FileEdit, Lock } from "lucide-react";

export default function AdminOverviewPage() {
  const [stats, setStats] = useState<any>(null);
  useEffect(() => { apiFetch("/admin/stats").then(setStats).catch(() => {}); }, []);

  const cards = stats ? [
    { label: "Total Registered Users", value: stats.total_users ?? stats.total_members, icon: Users, href: "/admin/members" },
    { label: "Active Users", value: stats.active_members, icon: Users, href: "/admin/members" },
    { label: "Inactive Users", value: stats.inactive_members, icon: UserX, href: "/admin/members" },
    { label: "Pending Approvals", value: stats.pending_members, icon: Users, href: "/admin/members" },
    { label: "Published Assignments", value: stats.assignments_published, icon: BookOpen, href: "/admin/assignments?status=published" },
    { label: "Draft Assignments", value: stats.assignments_draft, icon: FileEdit, href: "/admin/assignments?status=draft" },
    { label: "Closed Assignments", value: stats.assignments_closed, icon: Lock, href: "/admin/assignments?status=closed" },
    { label: "Archived Assignments", value: stats.assignments_archived, icon: Archive, href: "/admin/assignments?status=archived" },
    { label: "Total Submissions", value: stats.total_submissions, icon: FileText, href: "/admin/submissions" },
    { label: "Pending Submissions", value: stats.pending_submissions, icon: FileText, href: "/admin/submissions" },
    { label: "Sessions", value: stats.total_sessions, icon: CalendarCheck, href: "/admin/sessions" },
    { label: "Projects", value: stats.total_projects, icon: FolderGit2, href: "/dashboard/projects" },
    { label: "Questions", value: stats.total_questions, icon: HelpCircle, href: "/dashboard/questions" },
  ] : [];

  return (
    <DashboardShell title="Admin Overview">
      <div className="space-y-6">
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <Link key={c.label} href={c.href} className="card-pad hover:border-primary/30 transition-colors">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted">{c.label}</p>
                    <p className="mt-2 text-3xl font-semibold text-ink">{c.value}</p>
                  </div>
                  <div className="w-10 h-10 rounded-lg bg-primary-light text-primary flex items-center justify-center"><Icon size={20} /></div>
                </div>
              </Link>
            );
          })}
        </div>

        {stats?.recent_activity?.length > 0 && (
          <div className="card">
            <div className="p-5 border-b border-border flex items-center gap-2">
              <Clock size={18} className="text-primary" />
              <h2 className="font-semibold text-ink">Recent Activity</h2>
            </div>
            <div className="divide-y divide-border">
              {stats.recent_activity.map((a: any) => (
                <div key={a.id} className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-ink">{a.action}</p>
                    <p className="text-xs text-muted">{a.resource_type}{a.resource_id ? ` · ${a.resource_id.slice(0, 8)}` : ""}</p>
                  </div>
                  <span className="text-xs text-muted whitespace-nowrap">{new Date(a.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {!stats && <div className="text-sm text-muted">Loading stats or you may not have admin access.</div>}
      </div>
    </DashboardShell>
  );
}
