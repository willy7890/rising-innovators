"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, API_ORIGIN, getToken, getRefreshToken, tryRefresh } from "@/lib/api";
import type { Notification } from "@/lib/types";
import { Bell, X, MessageSquare, Megaphone, BookOpen, CalendarCheck, FolderGit2, CheckCircle2, ClipboardCheck } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";

/** True when the user is currently looking at this conversation. */
function viewingConversation(conversationId?: string | null, link?: string | null): boolean {
  if (typeof window === "undefined") return false;
  const cid = conversationId || (link && link.includes("?c=") ? link.split("?c=")[1].split("&")[0] : null);
  if (!cid) return false;
  const here = new URLSearchParams(window.location.search).get("c");
  return window.location.pathname.startsWith("/dashboard/messages") && here === cid;
}

/** Broadcast fresh message-unread totals to the shell nav badge. */
export function emitMsgUnread(detail: { total_unread?: number; total?: number; conversations?: { conversation_id: string; unread_count: number }[] }) {
  try {
    window.dispatchEvent(new CustomEvent("msg-unread", { detail }));
  } catch {}
}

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
    // Keep the Messages nav badge in sync even without a live socket (poll fallback).
    try {
      const s = await apiFetch<{ total_unread: number; conversations: { conversation_id: string; unread_count: number }[] }>("/messages/unread-summary");
      emitMsgUnread({ total_unread: s.total_unread, conversations: s.conversations });
    } catch {}
  }, []);

  const showPopup = useCallback((n: Notification) => {
    const prefs = prefsRef.current;
    // Never pop up for a conversation the user is already reading.
    if (n.type === "message" && viewingConversation(n.conversation_id, n.link)) {
      if (n.id) seenRef.current.add(n.id);
      refreshCounts();
      return;
    }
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
        const items = await apiFetch<Notification[]>("/notifications/");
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
        const items = await apiFetch<Notification[]>("/notifications/");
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
    let delay = 1000;
    const connect = async () => {
      if (closed) return;
      let token = getToken();
      if (!token && getRefreshToken()) {
        const ok = await tryRefresh();
        token = ok ? getToken() : null;
      }
      if (!token) {
        if (!closed) { retryRef.current = setTimeout(() => { void connect(); }, delay); delay = Math.min(delay * 2, 15000); }
        return;
      }
      const url = `${API_ORIGIN.replace(/^http/, "ws")}/api/v1/notifications/ws`;
      const ws = new WebSocket(url); wsRef.current = ws;
      ws.onopen = () => {
        delay = 1000;
        try { ws.send(JSON.stringify({ type: "auth", token })); } catch {}
      };
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === "notification" && data.notification) showPopup(data.notification);
          else if (data.type === "unread_counts") {
            emitMsgUnread(data);
            refreshCounts();
          }
        } catch {}
      };
      ws.onclose = (ev) => {
        if (closed) return;
        const schedule = () => { retryRef.current = setTimeout(() => { void connect(); }, delay); delay = Math.min(delay * 2, 15000); };
        // If auth failed, refresh token before reconnecting.
        if (ev?.code === 1008 && getRefreshToken()) {
          void tryRefresh().finally(schedule);
          return;
        }
        schedule();
      };
      ws.onerror = () => { try { ws.close(); } catch {} };
    };
    void connect();
    return () => { closed = true; clearTimeout(retryRef.current); try { wsRef.current?.close(); } catch {} };
  }, [showPopup, refreshCounts]);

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
        if (p.type === "message") {
          const senderName = p.actor_name || p.title.replace(/^New message in /, "") || "New message";
          const newCount = p.count && p.count > 1 ? p.count : null;
          return (
            <div key={p.key} className="bg-surface dark:bg-neutral-900 border border-border dark:border-neutral-700 rounded-xl shadow-xl p-4 flex gap-3 animate-[slideIn_.2s_ease-out] ri-pop-in" role="status">
              <Avatar name={senderName} src={p.actor_avatar_url} size={40} className="shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold tracking-widest text-primary uppercase">New Message</p>
                <p className="text-sm font-semibold text-ink dark:text-white truncate">{senderName}</p>
                <p className="text-sm text-muted dark:text-neutral-300 line-clamp-2">{p.message}</p>
                {newCount && <p className="text-xs font-medium text-primary mt-0.5">You have received {newCount} new messages.</p>}
                <div className="flex items-center gap-3 mt-1.5">
                  <p className="text-[11px] text-muted">{new Date(p.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                  {p.link && <button onClick={() => open(p)} className="text-xs font-semibold text-primary hover:underline">Open Conversation</button>}
                </div>
              </div>
              <button onClick={() => dismiss(p.key)} className="text-muted hover:text-ink shrink-0" aria-label="Dismiss"><X size={16}/></button>
            </div>
          );
        }
        return (
          <div key={p.key} className="bg-surface dark:bg-neutral-900 border border-border dark:border-neutral-700 rounded-xl shadow-xl p-4 flex gap-3 animate-[slideIn_.2s_ease-out]">
            <div className="w-9 h-9 rounded-full bg-primary-light dark:bg-primary/20 text-primary flex items-center justify-center shrink-0"><Icon size={18}/></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink dark:text-white">{headline}</p>
              <p className="text-sm text-muted dark:text-neutral-300 line-clamp-2">{p.message}</p>
              <p className="text-[11px] text-muted mt-1">{new Date(p.created_at).toLocaleTimeString()}</p>
              {p.link && <button onClick={() => open(p)} className="text-xs font-medium text-primary hover:underline mt-1">
                {p.type === "announcement" ? "Read announcement" : p.type === "assignment" ? "View assignment" : "View"}
              </button>}
            </div>
            <button onClick={() => dismiss(p.key)} className="text-muted hover:text-ink shrink-0" aria-label="Dismiss"><X size={16}/></button>
          </div>
        );
      })}
    </div>
  );
}
