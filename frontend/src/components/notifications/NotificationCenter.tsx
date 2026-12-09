"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, API_ORIGIN, getToken } from "@/lib/api";
import type { Notification } from "@/lib/types";
import { Bell, X, MessageSquare, Megaphone, BookOpen, CalendarCheck, FolderGit2, CheckCircle2, ClipboardCheck } from "lucide-react";

type Prefs = { popup_enabled: boolean; sound_enabled: boolean; show_previews: boolean; categories: string[] | null };
type Popup = Notification & { key: string; count?: number };

const ICONS: Record<string, any> = { message: MessageSquare, announcement: Megaphone, assignment: BookOpen, attendance: CalendarCheck, invitation: FolderGit2, review: CheckCircle2, submission: ClipboardCheck };

export function NotificationCenter() {
  const router = useRouter();
  const [popups, setPopups] = useState<Popup[]>([]);
  const [unread, setUnread] = useState(0);
  const prefsRef = useRef<Prefs>({ popup_enabled: true, sound_enabled: false, show_previews: true, categories: null });
  const seenRef = useRef<Set<string>>(new Set());
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<any>(null);

  const beep = useCallback(() => {
    if (!prefsRef.current.sound_enabled) return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const o = ctx.createOscillator(); o.frequency.value = 880; o.connect(ctx.destination); o.start();
      setTimeout(() => { o.stop(); ctx.close(); }, 180);
    } catch {}
  }, []);

  const refreshCounts = useCallback(async () => {
    try { const r = await apiFetch<{count:number}>("/notifications/unread-count"); setUnread(r.count); } catch {}
  }, []);

  const showPopup = useCallback((n: Notification) => {
    const prefs = prefsRef.current;
    if (!prefs.popup_enabled) return;
    if (prefs.categories && prefs.categories.length && !prefs.categories.includes(n.type)) return;
    const key = n.id || `${n.type}-${n.link}-${n.created_at}`;
    if (n.id && seenRef.current.has(n.id)) return;
    if (n.id) seenRef.current.add(n.id);
    const displayMsg = prefs.show_previews ? n.message : "You have a new notification.";
    setPopups((prev) => {
      // group message popups by link
      if (n.type === "message" && n.link) {
        const idx = prev.findIndex((p) => p.type === "message" && p.link === n.link);
        if (idx >= 0) {
          const copy = [...prev]; const cur = copy[idx];
          copy[idx] = { ...cur, count: (cur.count || 1) + 1, message: displayMsg, title: cur.title };
          return copy;
        }
      }
      return [{ ...n, message: displayMsg, key, count: 1 }, ...prev].slice(0, 4);
    });
    beep();
    refreshCounts();
  }, [beep, refreshCounts]);

  // Initial prefs + sync unseen DB notifications (offline delivery / poll for sync-endpoint events)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try { const p = await apiFetch<Prefs>("/notifications/preferences"); if (!cancelled) prefsRef.current = p; } catch {}
      refreshCounts();
      try {
        const items = await apiFetch<Notification[]>("/notifications");
        items.filter(i => !i.is_read && i.id).forEach(i => seenRef.current.add(i.id!));
        // don't popup backlog on first load; popup only new arrivals afterwards via WS/poll diff
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [refreshCounts]);

  // Poll diff (covers notifications created by sync endpoints) every 25s
  const firstPoll = useRef(true);
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        const items = await apiFetch<Notification[]>("/notifications");
        refreshCounts();
        if (firstPoll.current) { firstPoll.current = false; return; }
        const fresh = items.filter(i => !i.is_read && i.id && !seenRef.current.has(i.id));
        fresh.reverse().forEach(showPopup);
      } catch {}
    }, 25000);
    return () => clearInterval(t);
  }, [refreshCounts, showPopup]);

  // WebSocket realtime
  useEffect(() => {
    let closed = false;
    const connect = () => {
      const token = getToken(); if (!token || closed) return;
      const url = `${API_ORIGIN.replace(/^http/, "ws")}/api/v1/notifications/ws?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url); wsRef.current = ws;
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === "notification" && data.notification) showPopup(data.notification);
        } catch {}
      };
      ws.onclose = () => { if (!closed) retryRef.current = setTimeout(connect, 3000); };
      ws.onerror = () => { try { ws.close(); } catch {} };
    };
    connect();
    return () => { closed = true; clearTimeout(retryRef.current); try { wsRef.current?.close(); } catch {} };
  }, [showPopup]);

  useEffect(() => { localStorage.setItem("notif_unread", String(unread)); window.dispatchEvent(new CustomEvent("notif-count", { detail: unread })); }, [unread]);

  const dismiss = (key: string) => setPopups(p => p.filter(x => x.key !== key));
  const open = async (p: Popup) => {
    if (p.id) { try { await apiFetch(`/notifications/${p.id}/read`, { method: "POST" }); } catch {} }
    dismiss(p.key); refreshCounts();
    if (p.link) router.push(p.link);
  };

  if (!popups.length) return null;
  return (
    <div className="fixed top-20 right-3 sm:right-5 z-[70] space-y-2 w-[calc(100vw-1.5rem)] max-w-sm" aria-live="polite">
      {popups.map((p) => {
        const Icon = ICONS[p.type] || Bell;
        const groups: Record<string,string> = { message: "messages", announcement: "announcements", assignment: "assignments" };
        const headline = p.count && p.count > 1 ? `You have ${p.count} new ${groups[p.type] || "notifications"}.` : p.title;
        return (
          <div key={p.key} className="bg-surface dark:bg-neutral-900 border border-border dark:border-neutral-700 rounded-xl shadow-xl p-4 flex gap-3 animate-[slideIn_.2s_ease-out]">
            <div className="w-9 h-9 rounded-full bg-primary-light dark:bg-primary/20 text-primary flex items-center justify-center shrink-0"><Icon size={18}/></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink dark:text-white">{headline}</p>
              <p className="text-sm text-muted dark:text-neutral-300 line-clamp-2">{p.message}</p>
              <p className="text-[11px] text-muted mt-1">{new Date(p.created_at).toLocaleTimeString()}</p>
              {p.link && <button onClick={() => open(p)} className="text-xs font-medium text-primary hover:underline mt-1">
                {p.type === "message" ? "Open message" : p.type === "announcement" ? "Read announcement" : p.type === "assignment" ? "View assignment" : "View"}
              </button>}
            </div>
            <button onClick={() => dismiss(p.key)} className="text-muted hover:text-ink shrink-0" aria-label="Dismiss"><X size={16}/></button>
          </div>
        );
      })}
    </div>
  );
}
