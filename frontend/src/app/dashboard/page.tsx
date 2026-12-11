"use client";

import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import Link from "next/link";
import { Users, FolderGit2, CalendarCheck, BookOpen, FileText, MessageSquare, ArrowRight, Bell, Megaphone } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { DashboardGreeting } from "@/components/dashboard/DashboardGreeting";

export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<any>(null);
  const [myAttendance, setMyAttendance] = useState<any[]>([]);
  const [mySubs, setMySubs] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [notifs, setNotifs] = useState<any[]>([]);

  const isAdmin = user?.roles?.some((r) => ["ADMIN", "SUPER_ADMIN", "COORDINATOR"].includes(r));

  useEffect(() => {
    if (isAdmin) {
      apiFetch("/admin/stats").then(setStats).catch(() => {});
    }
    apiFetch("/attendance/my").then(setMyAttendance).catch(() => {});
    apiFetch("/assignments/submissions/my").then(setMySubs).catch(() => {});
    apiFetch("/assignments").then((d) => setAssignments(d.slice(0, 5))).catch(() => {});
    apiFetch<any[]>("/attendance/sessions").then((d) => setSessions(d.filter((s:any)=>s.is_open || new Date(s.start_time) > new Date()).slice(0,5))).catch(() => {});
    apiFetch<any[]>("/notifications/").then((d) => setNotifs(d.slice(0,5))).catch(() => {});
  }, [isAdmin]);

  const statCards = isAdmin && stats ? [
    { label: "Total Members", value: stats.total_members, icon: Users, color: "text-primary" },
    { label: "Active Members", value: stats.active_members, icon: Users, color: "text-primary" },
    { label: "Projects", value: stats.total_projects, icon: FolderGit2, color: "text-primary" },
    { label: "Sessions", value: stats.total_sessions, icon: CalendarCheck, color: "text-primary" },
    { label: "Assignments", value: stats.total_assignments, icon: BookOpen, color: "text-primary" },
    { label: "Pending Reviews", value: stats.pending_submissions, icon: FileText, color: "text-warning" },
  ] : [
    { label: "My Attendance", value: myAttendance.length, icon: CalendarCheck, color: "text-primary" },
    { label: "My Submissions", value: mySubs.length, icon: FileText, color: "text-primary" },
    { label: "Open Assignments", value: assignments.filter((a: any) => a.status === "published").length, icon: BookOpen, color: "text-primary" },
  ];

  return (
    <DashboardShell>
      <DashboardGreeting fullName={user?.full_name} />
      <div className="space-y-6">
        {!user?.is_approved && (
          <div className="p-4 rounded-lg bg-yellow-50 border border-yellow-200 text-yellow-800 text-sm">
            Your account is pending admin approval. Some features may be limited until approved.
          </div>
        )}

        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {statCards.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.label} className="card-pad">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted">{s.label}</p>
                    <p className="mt-2 text-3xl font-semibold text-ink">{s.value ?? "—"}</p>
                  </div>
                  <div className={`w-10 h-10 rounded-lg bg-primary-light flex items-center justify-center ${s.color}`}>
                    <Icon size={20} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="card">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h2 className="font-semibold text-ink">Recent Assignments</h2>
              <Link href="/dashboard/assignments" className="text-sm text-primary hover:underline flex items-center gap-1">View all <ArrowRight size={14} /></Link>
            </div>
            <div className="divide-y divide-border">
              {assignments.length === 0 ? (
                <EmptyState icon={BookOpen} title="No assignments yet" description="When coordinators publish assignments, they will appear here." />
              ) : assignments.map((a: any) => (
                <Link key={a.id} href={`/dashboard/assignments/${a.id}`} className="block p-4 hover:bg-black/5 dark:hover:bg-surface/10">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-ink">{a.title}</p>
                      <p className="text-sm text-muted mt-1 line-clamp-1">{a.description || "No description"}</p>
                    </div>
                    <span className={`badge ${a.priority === "high" ? "badge-red" : a.priority === "medium" ? "badge-yellow" : "badge-gray"}`}>{a.priority}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h2 className="font-semibold text-ink">Quick Actions</h2>
            </div>
            <div className="p-4 grid sm:grid-cols-2 gap-3">
              <Link href="/dashboard/attendance" className="p-4 rounded-lg border border-border hover:border-primary/40 hover:bg-primary-light/30 transition-colors">
                <CalendarCheck size={18} className="text-primary mb-2" />
                <p className="font-medium text-sm">Check in to a session</p>
                <p className="text-xs text-muted mt-1">Record your attendance</p>
              </Link>
              <Link href="/dashboard/assignments" className="p-4 rounded-lg border border-border hover:border-primary/40 hover:bg-primary-light/30 transition-colors">
                <BookOpen size={18} className="text-primary mb-2" />
                <p className="font-medium text-sm">View assignments</p>
                <p className="text-xs text-muted mt-1">See what's due</p>
              </Link>
              <Link href="/dashboard/projects" className="p-4 rounded-lg border border-border hover:border-primary/40 hover:bg-primary-light/30 transition-colors">
                <FolderGit2 size={18} className="text-primary mb-2" />
                <p className="font-medium text-sm">Explore projects</p>
                <p className="text-xs text-muted mt-1">Build and collaborate</p>
              </Link>
              <Link href="/dashboard/messages" className="p-4 rounded-lg border border-border hover:border-primary/40 hover:bg-primary-light/30 transition-colors">
                <MessageSquare size={18} className="text-primary mb-2" />
                <p className="font-medium text-sm">Open messages</p>
                <p className="text-xs text-muted mt-1">Connect with members</p>
              </Link>
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="card">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h2 className="font-semibold text-ink">Upcoming Sessions</h2>
              <Link href="/dashboard/attendance" className="text-sm text-primary hover:underline flex items-center gap-1">Attendance <ArrowRight size={14} /></Link>
            </div>
            <div className="divide-y divide-border">
              {sessions.length === 0 ? (
                <EmptyState icon={CalendarCheck} title="No upcoming sessions" description="Open or scheduled sessions will appear here." />
              ) : sessions.map((s: any) => (
                <Link key={s.id} href="/dashboard/attendance" className="block p-4 hover:bg-black/5 dark:hover:bg-white/10">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink truncate">{s.title}</p>
                      <p className="text-sm text-muted mt-0.5">{new Date(s.start_time).toLocaleString()}{s.location_name ? ` · ${s.location_name}` : ""}</p>
                    </div>
                    <span className={`badge ${s.is_open ? "badge-green" : "badge-gray"}`}>{s.is_open ? "Open" : "Scheduled"}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h2 className="font-semibold text-ink">Recent Notifications</h2>
              <Link href="/dashboard/notifications" className="text-sm text-primary hover:underline flex items-center gap-1">View all <ArrowRight size={14} /></Link>
            </div>
            <div className="divide-y divide-border">
              {notifs.length === 0 ? (
                <EmptyState icon={Bell} title="You're all caught up" description="Announcements and activity notifications will appear here." />
              ) : notifs.map((n: any) => (
                <Link key={n.id} href={n.link || "/dashboard/notifications"} className="block p-4 hover:bg-black/5 dark:hover:bg-white/10">
                  <div className="flex items-start gap-3">
                    <span className="w-8 h-8 rounded-lg bg-primary-light dark:bg-primary/15 text-primary flex items-center justify-center shrink-0">{n.type === "announcement" ? <Megaphone size={15}/> : <Bell size={15}/>}</span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{n.title}</p>
                      <p className="text-sm text-muted line-clamp-1">{n.message}</p>
                    </div>
                    {!n.is_read && <span className="w-2 h-2 rounded-full bg-primary shrink-0 mt-1.5" />}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="p-5 border-b border-border">
            <h2 className="font-semibold text-ink">My Recent Submissions</h2>
          </div>
          <div className="table-wrap border-0 rounded-none">
            <table className="table">
              <thead>
                <tr>
                  <th>Submission ID</th>
                  <th>Assignment</th>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {mySubs.length === 0 ? (
                  <tr><td colSpan={5}><EmptyState icon={FileText} title="No submissions yet" description="Submit an assignment and your progress will show up here." action={<Link href="/dashboard/assignments" className="btn-primary text-xs">Browse assignments</Link>} /></td></tr>
                ) : mySubs.slice(0, 5).map((s: any) => (
                  <tr key={s.id}>
                    <td className="font-mono text-xs text-muted">{s.id.slice(0, 8)}</td>
                    <td className="font-mono text-xs text-muted">{s.assignment_id.slice(0, 8)}</td>
                    <td>v{s.version}</td>
                    <td><StatusBadge status={s.status} /></td>
                    <td className="text-muted">{s.submitted_at ? new Date(s.submitted_at).toLocaleString() : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    approved: "badge-green",
    submitted: "badge-yellow",
    under_review: "badge-yellow",
    draft: "badge-gray",
    needs_improvement: "badge-red",
    resubmission_required: "badge-red",
    rejected: "badge-red",
    present: "badge-green",
    late: "badge-yellow",
    absent: "badge-red",
  };
  return <span className={map[status] || "badge-gray"}>{status.replace(/_/g, " ")}</span>;
}
