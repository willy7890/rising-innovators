"use client";

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { Menu, Bell, LogOut, User } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useEffect } from "react";
import { useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { BrandLockup } from "@/components/brand/BrandLogo";

export function Navbar({ onMenuClick }: { onMenuClick?: () => void }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const h = (e: any) => setUnread(Number(e.detail || 0));
    window.addEventListener("notif-count", h);
    const saved = Number(localStorage.getItem("notif_unread") || 0); if (saved) setUnread(saved);
    return () => window.removeEventListener("notif-count", h);
  }, []);

  return (
    <header className="sticky top-0 z-30 bg-surface border-b border-border">
      <div className="w-full px-4 sm:px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3">
          {onMenuClick && (
            <button className="lg:hidden p-2 -ml-2 text-muted hover:text-ink" onClick={onMenuClick}>
              <Menu size={20} />
            </button>
          )}
          <Link href={user ? "/dashboard" : "/"} className="flex min-w-0 items-center" aria-label="Rising Innovators Hub home">
            <BrandLockup className="min-w-0" markClassName="h-9 w-9" nameClassName="font-semibold tracking-tight text-ink truncate" />
          </Link>
        </div>

        <div className="flex items-center gap-2">
          {!user ? (
            <>
              <Link href="/login" className="btn-secondary">Log in</Link>
              <Link href="/register" className="btn-primary">Join</Link>
            </>
          ) : (
            <>
              <ThemeToggle />
              <Link href="/dashboard/notifications" className="p-2 relative text-muted hover:text-ink rounded-lg hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10" title="Notifications">
                <Bell size={20} />
                {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center">{unread > 99 ? "99+" : unread}</span>}
              </Link>
              <div className="relative">
                <button onClick={() => setOpen(!open)} className="flex items-center gap-2 pl-2 pr-1 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-surface/10">
                  <Avatar name={user.full_name} src={user.avatar_url} size={32} />
                  <span className="hidden sm:block text-sm font-medium text-ink max-w-[140px] truncate">{user.full_name}</span>
                </button>
                {open && (
                  <div className="absolute right-0 mt-2 w-48 bg-surface border border-border rounded-lg shadow-lg py-1">
                    <Link href="/dashboard/profile" className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-black/5 dark:hover:bg-surface/10" onClick={() => setOpen(false)}>
                      <User size={16} /> Profile
                    </Link>
                    <button onClick={logout} className="w-full flex items-center gap-2 px-4 py-2 text-sm hover:bg-black/5 dark:hover:bg-surface/10 text-left text-danger">
                      <LogOut size={16} /> Log out
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
