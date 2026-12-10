"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { Navbar } from "./Navbar";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Avatar } from "@/components/ui/Avatar";
import { BrandLogo, BrandLockup } from "@/components/brand/BrandLogo";
import {
  LayoutDashboard, Users, CalendarCheck, BookOpen, FileText, ClipboardCheck,
  FolderGit2, MessageSquare, Bell, User, Settings, Shield, BarChart3, MessagesSquare, HelpCircle, Mail, PanelLeftClose, PanelLeftOpen
} from "lucide-react";

type NavItem = { href: string; label: string; icon: any; roles?: string[] };

const navItems: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/community", label: "Community", icon: MessagesSquare },
  { href: "/dashboard/questions", label: "Questions", icon: HelpCircle },
  { href: "/dashboard/attendance", label: "Attendance", icon: CalendarCheck },
  { href: "/dashboard/sessions", label: "Sessions", icon: CalendarCheck },
  { href: "/dashboard/assignments", label: "Assignments", icon: BookOpen },
  { href: "/dashboard/submissions", label: "My Submissions", icon: FileText },
  { href: "/dashboard/projects", label: "Projects", icon: FolderGit2 },
  { href: "/dashboard/messages", label: "Messages", icon: MessageSquare },
  { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
  { href: "/dashboard/profile", label: "Profile", icon: User },
];

const adminItems: NavItem[] = [
  { href: "/admin", label: "Admin Overview", icon: Shield, roles: ["ADMIN", "SUPER_ADMIN", "COORDINATOR"] },
  { href: "/admin/members", label: "Members", icon: Users, roles: ["ADMIN", "SUPER_ADMIN"] },
  { href: "/admin/sessions", label: "Manage Sessions", icon: CalendarCheck, roles: ["ADMIN", "SUPER_ADMIN", "COORDINATOR"] },
  { href: "/admin/assignments", label: "Manage Assignments", icon: BookOpen, roles: ["ADMIN", "SUPER_ADMIN", "COORDINATOR"] },
  { href: "/admin/submissions", label: "Assignment Submissions", icon: ClipboardCheck, roles: ["ADMIN", "SUPER_ADMIN", "REVIEWER", "COORDINATOR"] },
  { href: "/admin/reports", label: "Reports & Audit", icon: BarChart3, roles: ["ADMIN", "SUPER_ADMIN"] },
  { href: "/admin/settings", label: "Settings", icon: Settings, roles: ["ADMIN", "SUPER_ADMIN"] },
];

function canSee(item: NavItem, roles: string[]) {
  if (!item.roles) return true;
  return item.roles.some((r) => roles.includes(r));
}

export function DashboardShell({ children, title, action, flush }: { children: React.ReactNode; title?: string; action?: React.ReactNode; flush?: boolean }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [msgUnread, setMsgUnread] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const s = await apiFetch<{ total_unread: number }>("/messages/unread-summary");
        if (alive) setMsgUnread(s.total_unread || 0);
      } catch {}
    };
    refresh();
    const onEvent = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (typeof d.total_unread === "number") setMsgUnread(d.total_unread);
      else if (typeof d.total === "number") setMsgUnread(d.total);
      else refresh();
    };
    window.addEventListener("msg-unread", onEvent);
    window.addEventListener("focus", refresh);
    const t = setInterval(refresh, 30000); // polling fallback if WS is down
    return () => { alive = false; window.removeEventListener("msg-unread", onEvent); window.removeEventListener("focus", refresh); clearInterval(t); };
  }, []);
  useEffect(() => { try { setCollapsed(localStorage.getItem("sidebar_collapsed") === "1"); } catch {} }, []);
  const toggleCollapsed = () => setCollapsed(v => { const nv = !v; try { localStorage.setItem("sidebar_collapsed", nv ? "1" : "0"); } catch {} return nv; });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg">
        <div className="text-muted">Loading...</div>
      </div>
    );
  }

  if (!user) {
    if (typeof window !== "undefined") window.location.href = "/login";
    return null;
  }

  const roles = user.roles || [];
  const visibleNav = navItems.filter((i) => canSee(i, roles));
  const visibleAdmin = adminItems.filter((i) => canSee(i, roles));

  const NavLinks = ({ rail = false }: { rail?: boolean } = {}) => (
    <nav className={`font-ui space-y-1 ${rail ? "p-2" : "p-3"}`}>
      {!rail && <p className="px-3 pt-2 pb-1 text-xs font-semibold text-muted uppercase tracking-wider">Workspace</p>}
      {visibleNav.map((item) => {
        const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
        const Icon = item.icon;
        return (
          <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)}
            className={`relative flex items-center ${rail ? "justify-center px-2" : "gap-3 px-3"} py-2 rounded-lg text-sm font-medium transition-colors ${active ? "bg-primary-light text-forest-700" : "text-muted hover:bg-black/5 dark:hover:bg-white/10 hover:text-ink"}`} title={rail ? item.label : undefined}>
            <Icon size={18} className="shrink-0" />
            {!rail && item.label}
            {item.href === "/dashboard/messages" && msgUnread > 0 && (
              rail
                ? <span className="absolute top-0.5 right-0.5 bg-primary text-white text-[9px] font-bold rounded-full min-w-[16px] h-4 px-0.5 flex items-center justify-center" aria-label={`${msgUnread} unread messages`}>{msgUnread > 99 ? "99+" : msgUnread}</span>
                : <span className="ml-auto bg-primary text-white text-[11px] font-bold rounded-full min-w-[20px] h-5 px-1 flex items-center justify-center" aria-label={`${msgUnread} unread messages`}>{msgUnread > 99 ? "99+" : msgUnread}</span>
            )}
          </Link>
        );
      })}
      {visibleAdmin.length > 0 && (
        <>
          {!rail && <p className="px-3 pt-4 pb-1 text-xs font-semibold text-muted uppercase tracking-wider">Administration</p>}
          {visibleAdmin.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)}
                className={`flex items-center ${rail ? "justify-center px-2" : "gap-3 px-3"} py-2 rounded-lg text-sm font-medium transition-colors ${active ? "bg-primary-light text-forest-700" : "text-muted hover:bg-black/5 dark:hover:bg-white/10 hover:text-ink"}`} title={rail ? item.label : undefined}>
                <Icon size={18} className="shrink-0" />
                {!rail && item.label}
              </Link>
            );
          })}
        </>
      )}
    </nav>
  );

  return (
    <div className="app-shell">
      {/* Desktop sidebar — flush to the absolute top-left corner, full height */}
      <aside className={`app-sidebar hidden lg:flex${collapsed ? " is-collapsed" : ""}`}>
        <div className={`app-sidebar__brand${collapsed ? " is-collapsed" : ""}`}>
          <Link href="/dashboard" className="app-sidebar__brand-link" aria-label="Rising Innovators Hub home" title="Rising Innovators Hub">
            {collapsed ? (
              <BrandLogo variant="mark" className="h-10 w-10" />
            ) : (
              <BrandLogo variant="full" className="h-12 max-w-full" />
            )}
          </Link>
        </div>
        <div className={`app-sidebar__head${collapsed ? " is-collapsed" : ""}`}>
          <Avatar name={user.full_name} src={user.avatar_url} size={40} />
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-medium text-ink truncate">{user.full_name}</p>
              <p className="text-xs text-muted truncate">{user.roles?.join(", ") || "Member"}</p>
            </div>
          )}
        </div>
        <div className="app-sidebar__scroll">
          <NavLinks rail={collapsed} />
        </div>
        <div className="app-sidebar__footer">
          <button onClick={toggleCollapsed} className="p-2 rounded-lg text-muted hover:text-ink hover:bg-black/5 dark:hover:bg-white/10" title={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
          </button>
        </div>
      </aside>

      {/* Right column: top navigation over the main content area */}
      <div className="app-content">
        <div className="app-topbar">
          <Navbar onMenuClick={() => setMobileOpen(!mobileOpen)} />
        </div>

        <main className={`app-main${flush ? " app-main--flush" : ""}`}>
          {(title || action) && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
              {title && <h1 className="font-display text-2xl sm:text-[1.7rem] font-medium leading-tight text-ink tracking-[-0.01em]">{title}</h1>}
              {action && <div>{action}</div>}
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Mobile drawer navigation */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-72 bg-surface border-r border-border overflow-y-auto">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <BrandLockup twoLine markClassName="h-8 w-8" nameClassName="font-semibold text-ink text-[15px]" />
              <button onClick={() => setMobileOpen(false)} className="ml-3 shrink-0 text-muted">Close</button>
            </div>
            <NavLinks />
          </aside>
        </div>
      )}

      <NotificationCenter />
    </div>
  );
}
