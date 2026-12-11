"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch, API_BASE, API_ORIGIN, getToken, getRefreshToken, tryRefresh } from "@/lib/api";
import type { Conversation, Message, User } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { Avatar } from "@/components/ui/Avatar";
import { Paperclip, Mic, Send, Smile, X, Reply, Pencil, Trash2, Copy, Pin, Play, Pause, Square, Download, FileText, Search, ArrowLeft, Users, CheckCheck, Image as ImageIcon, Video, FileUp, Camera, Info, MoreVertical, Pin as PinIcon, Star, VolumeX, Archive } from "lucide-react";
import { VoiceNote } from "@/components/chat/VoiceNote";
import { CameraCapture } from "@/components/chat/CameraCapture";
import { GroupCreateModal } from "@/components/chat/GroupCreateModal";
import { VideoMessage } from "@/components/chat/VideoMessage";

const MAX_MB = 25;
const IMG_EXT = [".jpg", ".jpeg", ".png", ".webp"];
const VID_EXT = [".mp4", ".webm", ".mov"];
const DOC_EXT = [".pdf", ".doc", ".docx", ".txt", ".md", ".zip", ".csv", ".ppt", ".pptx", ".xls", ".xlsx"];
const EMOJIS = ["😀","😂","😊","👍","❤️","🙏","🎉","👏","🔥","💯","😎","🤔","👀","✅","🚀","💡","📚","🎓","🤝","👋","😢","😮","🙌","⭐"];
function extOf(name: string) { const i = name.lastIndexOf("."); return i >= 0 ? name.slice(i).toLowerCase() : ""; }
function fmtSize(n?: number | null) { if (!n) return ""; return n > 1048576 ? `${(n/1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n/1024))} KB`; }
function fmtDur(s: number) { const m = Math.floor(s/60), sec = s%60; return `${m}:${String(sec).padStart(2,"0")}`; }

type Pending = { file: File; preview?: string; progress: number; error?: string; kind: string };

function xhrUpload(file: File, convId: string, onprog: (p:number)=>void, signal?: AbortSignal): Promise<any> {
  return new Promise((resolve, reject) => {
    const fd = new FormData(); fd.append("conversation_id", convId); fd.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/messages/attachments/upload`);
    const token = getToken(); if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onprog(Math.round(e.loaded/e.total*100)); };
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.onload = () => {
      try { const d = JSON.parse(xhr.responseText); if (xhr.status >= 200 && xhr.status < 300) resolve(d); else reject(new Error(d.detail || "Upload failed")); }
      catch { reject(new Error("Upload failed")); }
    };
    xhr.onerror = () => reject(new Error("Upload failed (network error)"));
    xhr.onabort = () => reject(new Error("Upload cancelled"));
    xhr.send(fd);
  });
}

function MessagesContent() {
  const { user } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const deepC = sp.get("c") || "";
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [users, setUsers] = useState<User[]>([]);
  const [targetUser, setTargetUser] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [convSearch, setConvSearch] = useState("");
  const [msgSearch, setMsgSearch] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [editText, setEditText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [msgMenuFor, setMsgMenuFor] = useState<string | null>(null);
  const [msgMenuPos, setMsgMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Message | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<"photo"|"video">("photo");
  const [showInfo, setShowInfo] = useState(false);
  const [convFilter, setConvFilter] = useState<"all"|"unread"|"favorites"|"groups">("all");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [headerMenu, setHeaderMenu] = useState(false);
  const [convLoading, setConvLoading] = useState(true);
  const [msgLoading, setMsgLoading] = useState(false);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  // voice
  const [recState, setRecState] = useState<"idle"|"recording"|"paused"|"preview">("idle");
  const [recSecs, setRecSecs] = useState(0);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<any>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const typingSentRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const nearBottomRef = useRef(true);
  const initialScrolledForRef = useRef<string | null>(null);
  const prevIdsRef = useRef<Set<string>>(new Set());
  const prependAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const [nearBottom, setNearBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);

  const attUrl = (a: any) => `${API_BASE}/messages/attachments/${a.id}/download?token=${encodeURIComponent(getToken() || "")}`;

  const loadConversations = useCallback(async () => { try { setConversations(await apiFetch<Conversation[]>("/messages/conversations")); } catch {} finally { setConvLoading(false); } }, []);
  const loadMessages = useCallback(async (convId: string, before?: string, prepend = false) => {
    try {
      const qs = before ? `?before=${encodeURIComponent(before)}&limit=100` : "?limit=100";
      const raw = await apiFetch<Message[]>(`/messages/conversations/${convId}/messages${qs}`);
      const data = raw.filter(d=>!d.is_deleted);
      setMessages(prev => prepend ? [...data.filter(d=>!prev.some(x=>x.id===d.id)), ...prev] : data);
    } catch {}
  }, []);

  useEffect(() => { loadConversations(); apiFetch<User[]>("/users").then(setUsers).catch(()=>{}); }, [loadConversations]);
  useEffect(() => { if (deepC && conversations.length) { const c = conversations.find(x=>x.id===deepC); if (c) setSelected(c); } }, [deepC, conversations]);
  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    else bottomRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
    nearBottomRef.current = true; setNearBottom(true); setUnseen(0);
  }, []);

  const onScrollChat = () => {
    const el = scrollRef.current; if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = dist < 140;
    nearBottomRef.current = near; setNearBottom(near);
    if (near) setUnseen(0);
  };

  // Smart scroll: initial position once per conversation; afterwards only follow
  // new messages when the user is already near the bottom. Prepending older
  // messages restores the exact scroll anchor. Typing/read/reaction updates
  // (which don't change message IDs) never scroll.
  useEffect(() => {
    if (!selected) return;
    const el = scrollRef.current;
    const ids = new Set(messages.map(m => m.id));
    if (initialScrolledForRef.current !== selected.id) {
      if (messages.length === 0 && msgLoading) return;
      initialScrolledForRef.current = selected.id;
      prevIdsRef.current = ids;
      requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; });
      nearBottomRef.current = true; setNearBottom(true); setUnseen(0);
      return;
    }
    if (prependAnchorRef.current && el) {
      const anchor = prependAnchorRef.current; prependAnchorRef.current = null;
      el.scrollTop = anchor.top + (el.scrollHeight - anchor.height);
      prevIdsRef.current = ids;
      return;
    }
    const fresh = messages.filter(m => !prevIdsRef.current.has(m.id));
    prevIdsRef.current = ids;
    if (!fresh.length) return;
    if (nearBottomRef.current) {
      scrollToBottom(true);
    } else {
      setUnseen(u => u + fresh.filter(m => m.sender_id !== user?.id).length);
    }
  }, [messages, selected?.id, selected, msgLoading, user?.id, scrollToBottom]);

  useEffect(() => { selectedIdRef.current = selected?.id || null; }, [selected?.id]);
  useEffect(() => { if (!msgMenuFor) setMsgMenuPos(null); }, [msgMenuFor]);
  useEffect(() => {
    if (!msgMenuFor) return;
    const close = () => setMsgMenuFor(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMsgMenuFor(null); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", onKey); window.removeEventListener("scroll", close, { capture: true }); window.removeEventListener("resize", close); };
  }, [msgMenuFor]);
  // Fixed-position menu (rendered outside the scrollable chat pane so it is
  // never clipped); flips above the bubble when there is no room below.
  const openMsgMenu = (m: Message, rect: DOMRect) => {
    const mine = m.sender_id === user?.id;
    const menuW = 192, menuH = (mine ? 5 : 3) * 38 + 10;
    const vw = window.innerWidth, vh = window.innerHeight;
    const x = Math.min(Math.max(8, mine ? rect.right - menuW : rect.left), Math.max(8, vw - menuW - 8));
    const y = rect.bottom + menuH + 8 <= vh ? rect.bottom + 6 : Math.max(8, rect.top - menuH - 6);
    setMsgMenuPos({ x, y });
    setMsgMenuFor(m.id);
  };

  // Explicitly mark a conversation read — only when the user is actually
  // viewing it (visible tab + open conversation), never on mere receipt.
  const lastReadMarkRef = useRef<Record<string, number>>({});
  const markRead = useCallback(async (convId: string) => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now - (lastReadMarkRef.current[convId] || 0) < 1500) return;
    lastReadMarkRef.current[convId] = now;
    try {
      const r = await apiFetch<{ total_unread: number; conversations: { conversation_id: string; unread_count: number }[] }>(`/messages/conversations/${convId}/read`, { method: "POST", body: JSON.stringify({}) });
      setConversations(prev => prev.map(c => c.id === convId ? { ...c, unread_count: 0 } : c));
      window.dispatchEvent(new CustomEvent("msg-unread", { detail: { total_unread: r.total_unread, conversations: r.conversations } }));
    } catch {}
  }, []);

  // WS connect (realtime + typing + unread sync) with automatic reconnection
  // (exponential backoff) and a resync on every (re)connect. If the socket
  // is down, the polling fallback below keeps conversations/messages fresh.
  useEffect(() => {
    if (!getToken() && !getRefreshToken()) return;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let delay = 1000;
    const connect = async () => {
      if (closed) return;
      // Fresh token per attempt: near-expiry tokens must not wedge reconnection.
      let token = getToken();
      if (!token && getRefreshToken()) {
        const ok = await tryRefresh();
        token = ok ? getToken() : null;
      }
      if (!token) {
        if (!closed) { retry = setTimeout(() => { void connect(); }, delay); delay = Math.min(delay * 2, 15000); }
        return;
      }
      const ws = new WebSocket(`${API_ORIGIN.replace(/^http/, "ws")}/api/v1/messages/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        delay = 1000;
        try { ws.send(JSON.stringify({ type: "auth", token })); } catch {}
        loadConversations();
        if (selectedIdRef.current) {
          const cid = selectedIdRef.current;
          apiFetch<Message[]>(`/messages/conversations/${cid}/messages?limit=100`).then(raw => {
            setMessages(prev => {
              const serverIds = new Set(raw.map(m => m.id));
              return [...raw, ...prev.filter(m => !serverIds.has(m.id))].sort((x, y) => new Date(x.created_at).getTime() - new Date(y.created_at).getTime());
            });
          }).catch(()=>{});
        }
      };
      ws.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data);
          const belongsHere = !d.conversation_id || !selectedIdRef.current || d.conversation_id === selectedIdRef.current;
          if (d.type === "message" && d.message) {
            if (belongsHere) setMessages(prev => prev.some(m=>m.id===d.message.id) ? prev.map(m=>m.id===d.message.id?d.message:m) : [...prev, d.message]);
            if (belongsHere && d.message.sender_id !== user?.id) markRead(d.conversation_id);
            loadConversations();
          } else if (d.type === "unread_counts") {
            const byId = new Map<string, number>((d.conversations || []).map((c: any) => [c.conversation_id, c.unread_count]));
            setConversations(prev => prev.map(c => byId.has(c.id) ? { ...c, unread_count: byId.get(c.id) || 0 } : (selectedIdRef.current === c.id ? c : { ...c, unread_count: c.id === d.conversation_id ? (typeof d.unread_count === "number" ? d.unread_count : c.unread_count || 0) : c.unread_count })));
            window.dispatchEvent(new CustomEvent("msg-unread", { detail: d }));
            if (d.conversation_id && d.conversation_id === selectedIdRef.current && document.visibilityState === "visible") markRead(d.conversation_id);
          } else if ((d.type === "message_edited" || d.type === "message_updated") && d.message) {
            if (belongsHere) setMessages(prev => prev.map(m=>m.id===d.message.id ? d.message : m));
            loadConversations();
          } else if (d.type === "message_deleted") {
            const mid = d.message_id || d.message?.id;
            if (belongsHere && mid) setMessages(prev => prev.filter(m=>m.id!==mid));
            loadConversations();
          } else if (d.type === "typing") {
            setTypingUsers(prev => d.typing ? [...new Set([...prev, d.user_id])] : prev.filter(u=>u!==d.user_id));
            if (d.typing) setTimeout(()=>setTypingUsers(prev=>prev.filter(u=>u!==d.user_id)), 3000);
          }
        } catch {}
      };
      ws.onclose = (ev) => {
        if (closed) return;
        const schedule = () => { retry = setTimeout(() => { void connect(); }, delay); delay = Math.min(delay * 2, 15000); };
        if (ev?.code === 1008 && getRefreshToken()) {
          void tryRefresh().finally(schedule);
          return;
        }
        schedule();
      };
      ws.onerror = () => { try { ws.close(); } catch {} };
    };
    void connect();
    return () => { closed = true; if (retry) clearTimeout(retry); try { wsRef.current?.close(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadConversations]);

  // Polling fallback: refresh the conversation list (unread badges) while
  // this page is open; guarantees updates even if WebSockets are unavailable.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") loadConversations(); }, 20000);
    return () => clearInterval(t);
  }, [loadConversations]);

  useEffect(() => {
    if (!selected) return;
    setEditing(null); setEditText(""); setMsgMenuFor(null); setDeleteTarget(null); setReplyTo(null);
    setUnseen(0); nearBottomRef.current = true; setNearBottom(true);
    setMsgLoading(true);
    loadMessages(selected.id).finally(() => {
      setMsgLoading(false);
      // Opening + viewing this conversation marks it read (explicit, visible only).
      markRead(selected.id);
    });
    const onVis = () => { if (document.visibilityState === "visible") markRead(selected.id); };
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(() => { if (document.visibilityState === "visible") loadMessages(selected.id).then(() => markRead(selected.id)); }, 6000);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [selected?.id, loadMessages, markRead]);

  const onTextChange = (v: string) => {
    setText(v);
    if (selected && wsRef.current?.readyState === 1 && Date.now() - typingSentRef.current > 1500) {
      typingSentRef.current = Date.now();
      wsRef.current.send(JSON.stringify({ type: "typing", conversation_id: selected.id, typing: true }));
    }
  };

  const autoGrow = () => { const el = textareaRef.current; if (el) { el.style.height = "auto"; el.style.height = Math.min(140, el.scrollHeight) + "px"; } };
  const openCamera = (m: "photo"|"video") => { setCameraMode(m); setCameraOpen(true); setShowAttach(false); };
  const onCameraSend = (file: File, caption: string) => {
    const kind = file.type.startsWith("video/") ? "video" : "image";
    setPending(p => [...p, { file, kind, progress: 0, preview: URL.createObjectURL(file) }]);
    if (caption) setText(caption);
    setTimeout(autoGrow, 50);
    setMsg("Photo/video ready — tap Send to deliver it.");
  };
  const startDirect = async (uid?: string) => {
    const id = uid || targetUser; if (!id) return;
    setMsg(null);
    try {
      const conv = await apiFetch<Conversation>("/messages/conversations", { method: "POST", body: JSON.stringify({ type: "direct", member_ids: [id] }) });
      await loadConversations(); setSelected(conv); router.replace(`/dashboard/messages?c=${conv.id}`);
    } catch (e:any) { setMsg(e.message); }
  };

  const createGroup = async () => {
    if (!groupName.trim() || groupMembers.length === 0) { setMsg("Enter a group name and select at least one member."); return; }
    try {
      const conv = await apiFetch<Conversation>("/messages/conversations", { method: "POST", body: JSON.stringify({ type: "group", title: groupName.trim(), member_ids: groupMembers }) });
      setShowGroupForm(false); setGroupName(""); setGroupMembers([]);
      await loadConversations(); setSelected(conv);
    } catch(e:any){ setMsg(e.message); }
  };

  const addPending = (files: FileList | null, kind: string) => {
    if (!files) return;
    const errs: string[] = []; const next: Pending[] = [];
    Array.from(files).forEach(f => {
      const ext = extOf(f.name);
      const ok = kind === "image" ? IMG_EXT.includes(ext) : kind === "video" ? VID_EXT.includes(ext) : DOC_EXT.includes(ext) || IMG_EXT.includes(ext) || VID_EXT.includes(ext);
      if (!ok) { errs.push(`${f.name}: unsupported type`); return; }
      if (f.size > MAX_MB*1024*1024) { errs.push(`${f.name}: larger than ${MAX_MB}MB`); return; }
      next.push({ file: f, kind, progress: 0, preview: f.type.startsWith("image/") || f.type.startsWith("video/") ? URL.createObjectURL(f) : undefined });
    });
    if (errs.length) setMsg(errs.join(" · "));
    setPending(p => [...p, ...next]); setShowAttach(false);
  };

  const send = async () => {
    if (!selected || sending) return;
    const hasText = text.trim().length > 0;
    if (!hasText && pending.length === 0 && recState !== "preview") return;
    setMsg(null); setSending(true);
    try {
      const ids: string[] = [];
      const items = [...pending];
      for (let i = 0; i < items.length; i++) {
        const idx = i;
        const att = await xhrUpload(items[idx].file, selected.id, (p) => setPending(cur => cur.map((x,j)=> j===idx ? {...x, progress:p} : x)));
        ids.push(att.id);
      }
      let vType = "voice";
      if (voiceBlob && recState === "preview") {
        const ext = (voiceBlob.type.includes("ogg") ? "ogg" : voiceBlob.type.includes("mp4") ? "m4a" : "webm");
        const vf = new File([voiceBlob], `voice-note.${ext}`, { type: voiceBlob.type || "audio/webm" });
        const att = await xhrUpload(vf, selected.id, () => {});
        ids.push(att.id); vType = "voice";
      }
      if (hasText || ids.length) {
        await apiFetch(`/messages/conversations/${selected.id}/messages`, { method: "POST",
          body: JSON.stringify({ content: text.trim(), message_type: ids.length ? (voiceBlob && recState==="preview" && !hasText ? "audio" : "text") : "text", reply_to_id: replyTo?.id || null, attachment_ids: ids }) });
      }
      setText(""); setPending([]); setReplyTo(null); setTimeout(autoGrow, 30);
      if (voiceUrl) URL.revokeObjectURL(voiceUrl);
      setVoiceBlob(null); setVoiceUrl(null); setRecState("idle"); setRecSecs(0);
      await loadMessages(selected.id); await loadConversations();
      if (wsRef.current?.readyState===1) wsRef.current.send(JSON.stringify({type:"typing", conversation_id:selected.id, typing:false}));
    } catch(e:any){ setMsg(e.message || "Failed to send. Please retry."); }
    finally { setSending(false); }
  };

  // Voice recording
  const startRec = async () => {
    setMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setMsg("Voice recording is not supported on this device/browser. You can attach an audio file instead."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const candidates = ["audio/webm;codecs=opus","audio/webm","audio/ogg;codecs=opus","audio/mp4","audio/mpeg",""];
      const mime = candidates.find(c => !c || MediaRecorder.isTypeSupported(c)) || "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = rec; chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        setVoiceBlob(blob); setVoiceUrl(URL.createObjectURL(blob)); setRecState("preview");
        stream.getTracks().forEach(t=>t.stop()); clearInterval(timerRef.current);
      };
      rec.start(); setRecSecs(0); setRecState("recording");
      timerRef.current = setInterval(()=>setRecSecs(s=>s+1), 1000);
    } catch(e:any){
      setMsg("Microphone permission was denied or unavailable. Allow microphone access in your browser settings, or attach an audio file instead.");
    }
  };
  const stopRec = () => { try{ recorderRef.current?.stop(); }catch{} };
  const pauseResume = () => {
    const r = recorderRef.current; if (!r) return;
    if (r.state === "recording" && typeof r.pause === "function") { r.pause(); setRecState("paused"); clearInterval(timerRef.current); }
    else if (r.state === "paused" && typeof r.resume === "function") { r.resume(); setRecState("recording"); timerRef.current = setInterval(()=>setRecSecs(s=>s+1),1000); }
    else setMsg("Pause/resume is not supported for recording on this browser.");
  };
  const discardVoice = () => { if (voiceUrl) URL.revokeObjectURL(voiceUrl); setVoiceBlob(null); setVoiceUrl(null); setRecState("idle"); setRecSecs(0); };

  const startEdit = (m: Message) => { setMsgMenuFor(null); setEditing(m); setEditText(m.content); requestAnimationFrame(() => { const el = scrollRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); setTimeout(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }, 350); }); };
  const cancelEdit = () => { setEditing(null); setEditText(""); };
  const saveEdit = async () => {
    if (!editing || savingEdit) return;
    const content = editText.trim();
    if (!content) { setMsg("Message cannot be empty."); return; }
    setSavingEdit(true);
    try {
      const out = await apiFetch<Message>(`/messages/messages/${editing.id}`, { method:"PATCH", body: JSON.stringify({content}) });
      setMessages(prev => prev.map(x => x.id === out.id ? out : x));
      cancelEdit();
    } catch(e:any){ setMsg(e.message); }
    finally { setSavingEdit(false); }
  };
  const requestDelete = (m: Message) => { setMsgMenuFor(null); setDeleteTarget(m); };
  const confirmDelete = async () => {
    const m = deleteTarget; if (!m || deleting) return;
    setDeleting(true);
    try {
      await apiFetch(`/messages/messages/${m.id}`, { method:"DELETE" });
      setMessages(prev => prev.filter(x => x.id !== m.id));
      if (editing?.id === m.id) cancelEdit();
      if (replyTo?.id === m.id) setReplyTo(null);
      setDeleteTarget(null);
      loadConversations();
    } catch(e:any){ setMsg(e.message); }
    finally { setDeleting(false); }
  };
  const pinMsg = async (m: Message) => { try{ await apiFetch(`/messages/messages/${m.id}/pin`,{method:"POST"}); if(selected) loadMessages(selected.id);}catch(e:any){setMsg(e.message);} };
  const react = async (m: Message, emoji: string) => { try{ const out = await apiFetch<Message>(`/messages/messages/${m.id}/reactions`,{method:"POST",body:JSON.stringify({emoji})}); setMessages(prev=>prev.map(x=>x.id===m.id?out:x)); }catch(e:any){setMsg(e.message);} };
  const copyMsg = async (m: Message) => { try{ await navigator.clipboard.writeText(m.content); setMsg("Copied."); }catch{} };
  const leave = async () => { if(!selected || !confirm("Leave this group/conversation?")) return; try{ await apiFetch(`/messages/conversations/${selected.id}/leave`,{method:"POST"}); setSelected(null); loadConversations(); }catch(e:any){setMsg(e.message);} };
  const memberSettings = async (patch:any) => { if(!selected) return; try{ const c = await apiFetch<Conversation>(`/messages/conversations/${selected.id}/members/me`,{method:"PATCH",body:JSON.stringify(patch)}); setSelected(c); loadConversations(); }catch(e:any){setMsg(e.message);} };
  const convAction = async (c: Conversation, patch: any) => {
    setMenuFor(null);
    try { await apiFetch(`/messages/conversations/${c.id}/members/me`, { method:"PATCH", body: JSON.stringify(patch) }); await loadConversations(); if (selected?.id===c.id) { const cs = await apiFetch<Conversation[]>("/messages/conversations"); const f = cs.find(x=>x.id===c.id); if (f) setSelected(f); } }
    catch(e:any){ setMsg(e.message); }
  };
  const renameGroup = async () => { if(!selected) return; const name = prompt("Group name", selected.title||""); if(!name) return; try{ const c = await apiFetch<Conversation>(`/messages/conversations/${selected.id}`,{method:"PATCH",body:JSON.stringify({title:name})}); setSelected(c); loadConversations(); }catch(e:any){setMsg(e.message);} };

  const [addMemberId, setAddMemberId] = useState("");
  const refreshSelected = async () => { await loadConversations(); try { const cs = await apiFetch<Conversation[]>("/messages/conversations"); const c = cs.find(x=>x.id===selected?.id); if (c) setSelected(c); } catch {} };
  const addMember = async () => { if(!selected || !addMemberId) return; try{ await apiFetch(`/messages/conversations/${selected.id}/members`,{method:"POST",body:JSON.stringify({user_ids:[addMemberId]})}); setAddMemberId(""); refreshSelected(); }catch(e:any){setMsg(e.message);} };
  const removeMember = async (uid: string) => { if(!selected || !confirm("Remove this member from the group?")) return; try{ await apiFetch(`/messages/conversations/${selected.id}/members/${uid}`,{method:"DELETE"}); refreshSelected(); }catch(e:any){setMsg(e.message);} };
  const toggleMemberAdmin = async (uid: string, cur: boolean) => { if(!selected) return; try{ await apiFetch(`/messages/conversations/${selected.id}/members/${uid}`,{method:"PATCH",body:JSON.stringify({is_admin:!cur})}); refreshSelected(); }catch(e:any){setMsg(e.message);} };

  const filteredConvs = conversations
    .filter(c => convFilter==="all" ? true : convFilter==="unread" ? (c.unread_count||0) > 0 : convFilter==="favorites" ? !!c.is_favorite : c.type==="group")
    .filter(c => {
      const name = displayName(c);
      return !convSearch || name.toLowerCase().includes(convSearch.toLowerCase());
    })
    .sort((a,b) => Number(b.pinned||false) - Number(a.pinned||false) || ((b.last_message_at||"") > (a.last_message_at||"") ? 1 : -1));
  function displayName(c: Conversation) {
    if (c.title) return c.title;
    const other = c.members?.find(m=>m.user_id!==user?.id);
    return other?.full_name || (c.type==="group" ? "Group" : "Direct conversation");
  }
  const visibleMessages = useMemo(() => { const live = messages.filter(m=>!m.is_deleted); return msgSearch ? live.filter(m=>m.content.toLowerCase().includes(msgSearch.toLowerCase())) : live; }, [messages, msgSearch]);
  const dateLabel = (iso: string) => {
    const d = new Date(iso); const today = new Date(); const yest = new Date(); yest.setDate(today.getDate()-1);
    if (d.toDateString()===today.toDateString()) return "Today";
    if (d.toDateString()===yest.toDateString()) return "Yesterday";
    return d.toLocaleDateString([], { weekday:"short", day:"numeric", month:"short", year:"numeric" });
  };
  const pinned = messages.filter(m=>m.is_pinned);
  const replyOf = (m: Message) => messages.find(x=>x.id===m.reply_to_id);
  const senderName = (m: Message) => users.find(u=>u.id===m.sender_id)?.full_name || m.sender_id===user?.id ? (users.find(u=>u.id===m.sender_id)?.full_name || user?.full_name || "You") : "Member";

  return (
    <DashboardShell flush>
      <div className="flex flex-col flex-1 min-h-0">
        {msg && <div className="m-2 mb-0 p-2.5 rounded-lg text-sm border bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-100 flex justify-between gap-2 shrink-0"><span>{msg}</span><button onClick={()=>setMsg(null)}><X size={14}/></button></div>}
        <div className="flex flex-1 min-h-0 relative">
          {/* Sidebar */}
          <div className={`bg-surface dark:bg-neutral-900 border-r border-border dark:border-neutral-800 flex-col w-full sm:w-[340px] lg:w-[32%] lg:max-w-[430px] lg:min-w-[300px] shrink-0 min-h-0 ${selected ? "hidden lg:flex" : "flex"}`}>
            <div className="p-4 border-b border-border dark:border-neutral-800 space-y-3">
              <div className="flex items-center justify-between"><h2 className="font-semibold text-ink dark:text-white text-lg">Chats</h2>
                <button type="button" className="btn-primary text-xs px-3 py-2 inline-flex items-center gap-1.5" onClick={()=>setShowGroupForm(true)}><Users size={14}/> New Group</button></div>
              <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"/><input className="input pl-9 dark:bg-neutral-800 dark:text-white" placeholder="Search conversations / users" value={convSearch} onChange={e=>setConvSearch(e.target.value)} /></div>
              <div className="flex gap-1.5 flex-wrap">
                {(["all","unread","favorites","groups"] as const).map(f=>(
                  <button key={f} onClick={()=>setConvFilter(f)} className={`px-2.5 py-1 rounded-full text-xs font-medium capitalize ${convFilter===f?"bg-primary text-white":"bg-gray-100 dark:bg-neutral-800 text-muted dark:text-neutral-300 hover:text-ink dark:hover:text-white"}`}>{f}</button>
                ))}
              </div>
              <div className="flex gap-2">
                <select className="input text-sm dark:bg-neutral-800 dark:text-white" value={targetUser} onChange={e=>setTargetUser(e.target.value)}>
                  <option value="">Message a member...</option>
                  {users.filter(u=>u.id!==user?.id).map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}
                </select>
                <button className="btn-primary text-xs px-3" onClick={()=>startDirect()}>Start</button>
              </div>
              {convSearch && users.filter(u=>u.id!==user?.id && u.full_name.toLowerCase().includes(convSearch.toLowerCase())).slice(0,5).map(u=>(
                <button key={u.id} onClick={()=>startDirect(u.id)} className="w-full text-left text-sm p-2 rounded hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/5 text-ink dark:text-white flex items-center gap-2">
                  <Avatar name={u.full_name} src={u.avatar_url} size={28}/> {u.full_name}
                </button>))}
            </div>
            <div className="divide-y divide-border dark:divide-neutral-800 overflow-y-auto flex-1">
              {convLoading && Array.from({length:5}).map((_,i)=>(
                <div key={i} className="p-3 flex items-center gap-3 animate-pulse"><div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-neutral-700"/><div className="flex-1 space-y-2"><div className="h-3 w-2/3 bg-gray-200 dark:bg-neutral-700 rounded"/><div className="h-3 w-1/2 bg-gray-100 dark:bg-neutral-800 rounded"/></div></div>
              ))}
              {!convLoading && filteredConvs.filter(c=>!c.archived).map(c=>(
                <div key={c.id} className="relative group/conv" onContextMenu={(e)=>{e.preventDefault(); setMenuFor(menuFor===c.id?null:c.id);}}>
                  <button onClick={()=>{setSelected(c); router.replace(`/dashboard/messages?c=${c.id}`);}} className={`w-full text-left px-3 py-2.5 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/5 ${selected?.id===c.id?"bg-primary-light/40 dark:bg-primary/10":""}`}>
                    <div className="flex items-center gap-3">
                      <div className="relative shrink-0"><Avatar name={displayName(c)} src={c.group_avatar_url || c.members?.find(m=>m.user_id!==user?.id)?.avatar_url} size={44}/>
                        {c.type!=="group" && c.members?.find(m=>m.user_id!==user?.id)?.is_online && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-white dark:border-neutral-900"/>}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between gap-2 items-center"><p className={`truncate text-[15px] ${c.unread_count?"font-semibold text-ink dark:text-white":"font-medium text-ink dark:text-white"}`}>{displayName(c)}</p>
                          <span className={`text-[11px] shrink-0 ${c.unread_count?"text-primary font-semibold":"text-muted"}`}>{c.last_message_at?new Date(c.last_message_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):""}</span></div>
                        <div className="flex justify-between gap-2 items-center">
                          <p className={`text-[13px] truncate ${c.unread_count?"text-ink dark:text-neutral-100 font-medium":"text-muted"}`}>{c.last_message || c.type}</p>
                          <span className="flex items-center gap-1 shrink-0">
                            {c.pinned && <PinIcon size={12} className="text-muted rotate-45"/>}
                            {c.is_favorite && <Star size={12} className="text-amber-500 fill-amber-500"/>}
                            {c.is_muted && <VolumeX size={13} className="text-muted"/>}
                            {!!c.unread_count && <span className="bg-primary text-white text-[11px] font-bold rounded-full min-w-[20px] h-5 px-1 flex items-center justify-center">{c.unread_count > 99 ? "99+" : c.unread_count}</span>}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                  <button className="absolute right-1.5 bottom-1.5 p-1 rounded-full bg-surface dark:bg-neutral-800 border border-border dark:border-neutral-700 text-muted opacity-0 group-hover/conv:opacity-100 focus:opacity-100" aria-label="Conversation options" onClick={(e)=>{e.stopPropagation(); setMenuFor(menuFor===c.id?null:c.id);}}><MoreVertical size={14}/></button>
                  {menuFor===c.id && (
                    <div className="absolute right-2 top-2 z-40 w-48 bg-surface dark:bg-neutral-800 border border-border dark:border-neutral-700 rounded-xl shadow-xl py-1 text-sm ri-pop-in" onClick={(e)=>e.stopPropagation()}>
                      <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white flex gap-2 items-center" onClick={()=>convAction(c,{pinned:!c.pinned})}><PinIcon size={14}/>{c.pinned?"Unpin chat":"Pin chat"}</button>
                      <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white flex gap-2 items-center" onClick={()=>convAction(c,{is_favorite:!c.is_favorite})}><Star size={14}/>{c.is_favorite?"Remove favorite":"Add to favorites"}</button>
                      <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white flex gap-2 items-center" onClick={()=>convAction(c,{is_muted:!c.is_muted})}><VolumeX size={14}/>{c.is_muted?"Unmute":"Mute notifications"}</button>
                      <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white flex gap-2 items-center" onClick={()=>convAction(c,{archived:!c.archived})}><Archive size={14}/>{c.archived?"Unarchive":"Archive chat"}</button>
                      <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white" onClick={()=>convAction(c,{mark_unread:true})}>Mark as unread</button>
                    </div>
                  )}
                </div>))}
              {!convLoading && filteredConvs.filter(c=>!c.archived).length===0 && <div className="p-6 text-sm text-muted text-center">No conversations here yet.<br/><span className="text-xs">Search for a member above or tap New Group.</span></div>}
              {conversations.some(c=>c.archived) && <p className="px-4 pt-3 text-xs font-semibold text-muted uppercase">Archived</p>}
              {conversations.filter(c=>c.archived).map(c=>(
                <button key={c.id} onClick={()=>setSelected(c)} className="w-full text-left p-3 text-sm text-muted hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/5">{displayName(c)} (archived)</button>))}
            </div>
          </div>

          {/* Main */}
          <div className={`flex-col overflow-hidden flex-1 min-w-0 min-h-0 relative ${selected ? "flex" : "hidden lg:flex"}`}>
            <div className="px-3 py-2.5 border-b border-border dark:border-neutral-800 flex items-center gap-2 bg-surface dark:bg-neutral-900">
              <button className="lg:hidden p-1.5 text-muted shrink-0" onClick={()=>{setSelected(null); router.replace("/dashboard/messages");}} aria-label="Back to conversations"><ArrowLeft size={19}/></button>
              {selected ? (
                <>
                  <button className="flex items-center gap-2.5 min-w-0 flex-1 text-left" onClick={()=>setShowInfo(v=>!v)}>
                    <Avatar name={displayName(selected)} src={selected.group_avatar_url || selected.members?.find(m=>m.user_id!==user?.id)?.avatar_url} size={40} className="shrink-0"/>
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink dark:text-white truncate text-[15px]">{displayName(selected)}</span>
                      <span className="block text-xs text-muted truncate">
                        {selected.type === "group"
                          ? `${selected.members?.length||0} participants${typingUsers.length ? " · typing…" : ""}`
                          : (selected.members?.find(m=>m.user_id!==user?.id)?.is_online ? "Online" : "Member") + (typingUsers.length ? " · typing…" : "")}
                      </span>
                    </span>
                  </button>
                  <button className="p-2 rounded-full text-muted hover:text-ink hover:bg-gray-100 dark:hover:bg-surface/10 shrink-0" title="Search in conversation" aria-label="Search in conversation" onClick={()=>setShowChatSearch(v=>!v)}><Search size={18}/></button>
                  <button className="p-2 rounded-full text-muted hover:text-ink hover:bg-gray-100 dark:hover:bg-surface/10 shrink-0" title="Take photo / record video" aria-label="Camera" onClick={()=>openCamera("photo")}><Camera size={18}/></button>
                  <button className="p-2 rounded-full text-muted hover:text-ink hover:bg-gray-100 dark:hover:bg-surface/10 shrink-0" title="Conversation information" aria-label="Conversation information" onClick={()=>setShowInfo(v=>!v)}><Info size={18}/></button>
                  <div className="relative shrink-0">
                    <button className="p-2 rounded-full text-muted hover:text-ink hover:bg-gray-100 dark:hover:bg-surface/10" title="Conversation options" aria-label="Conversation options" onClick={()=>setHeaderMenu(v=>!v)}><MoreVertical size={18}/></button>
                    {headerMenu && (
                      <div className="absolute right-0 top-11 z-40 w-52 bg-surface dark:bg-neutral-800 border border-border dark:border-neutral-700 rounded-xl shadow-xl py-1 text-sm ri-pop-in">
                        <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white" onClick={()=>{setHeaderMenu(false); setShowInfo(true);}}>Conversation info</button>
                        <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white" onClick={()=>{setHeaderMenu(false); setShowChatSearch(true);}}>Search in conversation</button>
                        <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white" onClick={()=>{setHeaderMenu(false); memberSettings({archived:!selected.archived});}}>{selected.archived?"Unarchive":"Archive chat"}</button>
                        <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white" onClick={()=>{setHeaderMenu(false); memberSettings({is_muted:!selected.is_muted});}}>{selected.is_muted?"Unmute":"Mute notifications"}</button>
                        <button className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-red-600" onClick={()=>{setHeaderMenu(false); leave();}}>Leave conversation</button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <h2 className="font-semibold text-ink dark:text-white">Select a conversation</h2>
              )}
            </div>
            {selected && showChatSearch && (
              <div className="px-3 py-2 border-b border-border dark:border-neutral-800 flex gap-2 items-center bg-black/5 dark:bg-surface/5 dark:bg-neutral-900">
                <Search size={15} className="text-muted shrink-0"/>
                <input className="input !py-1.5 text-sm dark:bg-neutral-800 dark:text-white" placeholder="Search in this conversation" value={msgSearch} onChange={e=>setMsgSearch(e.target.value)} autoFocus />
                <button className="btn-secondary text-xs shrink-0" onClick={()=>{setMsgSearch(""); setShowChatSearch(false);}}>Close</button>
              </div>
            )}
            {selected && (
              <div className="px-3 py-1.5 border-b border-border dark:border-neutral-800 flex gap-1.5 flex-wrap bg-surface dark:bg-neutral-900">
                <button className="btn-secondary text-[11px] px-2 py-1" onClick={()=>memberSettings({archived: !selected.archived})}>{selected.archived?"Unarchive":"Archive"}</button>
                <button className="btn-secondary text-[11px] px-2 py-1" onClick={()=>memberSettings({is_muted: !selected.is_muted})}>{selected.is_muted?"Unmute":"Mute"}</button>
                {selected.type==="group" && (selected.is_admin || selected.created_by===user?.id) && <button className="btn-secondary text-[11px] px-2 py-1" onClick={renameGroup}>Rename group</button>}
                <button className="btn-secondary text-[11px] px-2 py-1 text-red-600" onClick={leave}>Leave</button>
              </div>
            )}
            {pinned.length>0 && selected && <div className="px-3 py-1.5 bg-yellow-50 dark:bg-yellow-950/40 text-xs text-yellow-800 dark:text-yellow-200 flex gap-1 items-center"><Pin size={12}/> Pinned: {pinned[pinned.length-1].content.slice(0,80)}</div>}
            {replyTo && <div className="px-3 py-2 bg-black/5 dark:bg-surface/5 dark:bg-neutral-800 text-xs flex justify-between gap-2"><span className="truncate">Replying to: {replyTo.content.slice(0,80)}</span><button onClick={()=>setReplyTo(null)}><X size={14}/></button></div>}

            <div ref={scrollRef} onScroll={onScrollChat} className="flex-1 min-h-0 p-3 sm:p-4 overflow-y-auto chat-bg chat-scroll space-y-2.5">
              {selected && messages.length>=100 && <div className="flex justify-center pb-1"><button className="btn-secondary text-xs !py-1.5 dark:bg-neutral-800 dark:text-white" disabled={msgLoading} onClick={()=>{ const el=scrollRef.current; if(el) prependAnchorRef.current={height:el.scrollHeight, top:el.scrollTop}; loadMessages(selected.id, messages[0].created_at, true); }}>{msgLoading?"Loading…":"Load earlier messages"}</button></div>}
              {msgLoading && <div className="space-y-2 animate-pulse py-2"><div className="h-10 w-1/3 bg-surface/70 dark:bg-neutral-800 rounded-2xl"/><div className="h-10 w-1/4 ml-auto bg-surface/70 dark:bg-neutral-800 rounded-2xl"/><div className="h-16 w-1/2 bg-surface/70 dark:bg-neutral-800 rounded-2xl"/></div>}
              {!selected ? <p className="text-sm text-muted text-center py-10">Choose a conversation to start messaging.</p>
               : !msgLoading && visibleMessages.length===0 ? <div className="text-center py-12 text-muted text-sm">No messages yet. Say hello 👋</div>
               : visibleMessages.map((m, idx)=>{
                const mine = m.sender_id===user?.id;
                const sender = users.find(u=>u.id===m.sender_id);
                const rp = replyOf(m);
                const showSep = idx===0 || new Date(visibleMessages[idx-1].created_at).toDateString() !== new Date(m.created_at).toDateString();
                return (<>
                {showSep && <div className="flex justify-center py-2"><span className="bg-surface dark:bg-neutral-800 text-muted dark:text-neutral-300 text-[11px] font-medium rounded-lg px-2.5 py-1 shadow-sm border border-border/60 dark:border-neutral-700">{dateLabel(m.created_at)}</span></div>}
                <div key={m.id} className={`flex ri-msg-in ${mine?"justify-end":"justify-start"}`}>
                  <div className={`flex items-end gap-2 max-w-[88%] sm:max-w-[75%] ${mine?"flex-row-reverse":""}`}>
                    <Avatar name={sender?.full_name || "Member"} src={sender?.avatar_url} size={28} className="shrink-0" />
                    <div onContextMenu={(e)=>{e.preventDefault(); openMsgMenu(m, e.currentTarget.getBoundingClientRect());}} className={`rounded-2xl px-3 py-2 text-sm shadow-sm ${mine?"bg-primary text-white":"bg-surface dark:bg-neutral-800 border border-border dark:border-neutral-700 text-ink dark:text-white"}`}>
                      {!mine && <p className="text-[11px] font-medium mb-1 opacity-80">{sender?.full_name||"Member"}</p>}
                      {rp && <div className={`text-xs rounded px-2 py-1 mb-1 border-l-2 ${mine?"bg-surface/20 border-white/60":"bg-black/5 dark:bg-surface/5 dark:bg-neutral-700 border-primary"}`}>{rp.content.slice(0,100)}</div>}
                      {editing?.id === m.id ? (
                        <div className="w-[min(420px,72vw)]">
                          <textarea autoFocus rows={3} value={editText} aria-label="Edit message" placeholder="Edit message"
                            className={`w-full rounded-lg px-2 py-1.5 text-sm outline-none resize-y ${mine?"bg-surface text-ink dark:bg-neutral-800 dark:text-white":"bg-black/5 dark:bg-neutral-700 text-ink dark:text-white"}`}
                            onChange={e=>setEditText(e.target.value)}
                            onKeyDown={e=>{ if(e.key==="Enter"&&!e.shiftKey){e.preventDefault(); saveEdit();} if(e.key==="Escape"){e.preventDefault(); cancelEdit();} }} />
                          <div className="flex gap-1.5 justify-end mt-1.5">
                            <button className="btn-secondary text-xs !py-1" onClick={cancelEdit} disabled={savingEdit}>Cancel</button>
                            <button className="btn-primary text-xs !py-1" onClick={saveEdit} disabled={savingEdit || !editText.trim() || editText.trim()===m.content.trim()}>{savingEdit?"Saving…":"Save Changes"}</button>
                          </div>
                        </div>
                      ) : m.is_deleted ? <p className="italic opacity-70">🚫 This message was deleted</p> : <>
                        {(m.attachments||[]).map(a=>{
                          const url = attUrl(a); const ct = a.file_type||""; const name = a.file_name.toLowerCase();
                          if (ct.startsWith("image/")) return <div key={a.id} className="mb-1"><img src={url} alt={a.file_name} loading="lazy" className="rounded-lg max-w-[280px] w-full cursor-pointer" onClick={()=>setLightbox(url)} /><a href={url} download={a.file_name} className="text-xs underline inline-flex items-center gap-1 mt-1"><Download size={12}/> {a.file_name}</a></div>;
                          if (ct.startsWith("video/") || name.endsWith(".mp4") || name.endsWith(".mov") || (name.endsWith(".webm") && ct.startsWith("video/"))) return <div key={a.id} className="mb-1"><VideoMessage src={url} fileName={a.file_name} /></div>;
                          if (ct.startsWith("audio/") || name.endsWith(".webm") || name.endsWith(".ogg") || name.endsWith(".mp3") || name.endsWith(".wav") || name.endsWith(".m4a")) return <div key={a.id} className="mb-1"><VoiceNote src={url} messageId={a.id} senderName={sender?.full_name} avatarSrc={sender?.avatar_url} mine={mine} /></div>;
                          return <div key={a.id} className="mb-1 flex items-center gap-2 border border-border/50 rounded-lg p-2"><FileText size={18}/><div className="min-w-0"><p className="text-xs font-medium truncate max-w-[180px]">{a.file_name}</p><p className="text-[11px] opacity-70">{fmtSize(a.file_size)}</p></div><a href={url} download={a.file_name} className="ml-auto shrink-0" title="Download"><Download size={16}/></a></div>;
                        })}
                        {m.content && !["Sent a image","Sent a video","Sent a audio","Sent a document"].includes(m.content) && <p className="whitespace-pre-wrap break-words">{m.content}</p>}
                      </>}
                      {!!m.reactions?.length && <div className="flex gap-1 mt-1 flex-wrap">{m.reactions.map(r=><span key={r.emoji} className="text-xs bg-black/10 dark:bg-surface/10 rounded-full px-1.5 py-0.5">{r.emoji} {r.count}</span>)}</div>}
                      <p className={`text-[10px] mt-1 flex items-center gap-1 justify-end ${mine?"text-white/80":"text-muted"}`}>
                        {m.is_pinned && <Pin size={10}/>} {m.is_edited && !m.is_deleted && <span title={m.updated_at?`Edited ${new Date(m.updated_at).toLocaleString()}`:undefined}>Edited · </span>}
                        {new Date(m.created_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}
                        {mine && (m.is_deleted ? null : <CheckCheck size={13}/>)}
                      </p>
                      {!m.is_deleted && editing?.id !== m.id && <div className={`flex gap-1 mt-1 items-center ${mine?"justify-end":""}`}>
                        {["👍","❤️","😂","🎉"].map(e=><button key={e} onClick={()=>react(m,e)} className="text-xs opacity-80 hover:opacity-100">{e}</button>)}
                        <button title="Message options" aria-label="Message options" aria-haspopup="menu" aria-expanded={msgMenuFor===m.id}
                          className="p-1 opacity-70 hover:opacity-100"
                          onClick={(e)=>{e.stopPropagation(); if(msgMenuFor===m.id){setMsgMenuFor(null);}else{openMsgMenu(m, e.currentTarget.getBoundingClientRect());}}}><MoreVertical size={14}/></button>
                      </div>}
                    </div>
                  </div>
                </div></>);})}
              <div ref={bottomRef}/>
            </div>

            {selected && !nearBottom && unseen > 0 && (
              <button type="button" onClick={()=>scrollToBottom(true)} aria-label="Jump to latest messages"
                className="absolute bottom-32 right-4 z-30 bg-primary text-white text-xs font-semibold rounded-full px-3.5 py-2 shadow-lg hover:bg-primary-dark ri-pop-in">
                {unseen} new message{unseen===1?"":"s"} ↓
              </button>
            )}
            {/* pending uploads */}
            {pending.length>0 && <div className="px-3 py-2 border-t border-border dark:border-neutral-800 flex gap-2 flex-wrap bg-surface dark:bg-neutral-900">
              {pending.map((p,i)=>(
                <div key={i} className="relative border border-border dark:border-neutral-700 rounded-lg p-1.5 w-32">
                  {p.preview && p.file.type.startsWith("image/") ? <img src={p.preview} className="w-full h-20 object-cover rounded"/> : p.preview && p.file.type.startsWith("video/") ? <video src={p.preview} className="w-full h-20 object-cover rounded bg-black"/> : <div className="h-20 flex items-center justify-center text-xs text-center px-1">{p.file.name}</div>}
                  <div className="h-1 bg-gray-200 rounded mt-1"><div className="h-1 bg-primary rounded" style={{width:`${p.progress}%`}}/></div>
                  <p className="text-[10px] text-muted truncate mt-1">{p.file.name} · {p.progress?`${p.progress}%`:"Ready"}</p>
                  <button className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-0.5" onClick={()=>setPending(cur=>cur.filter((_,j)=>j!==i))}><X size={12}/></button>
                </div>))}
            </div>}

            {/* voice preview / recording bar */}
            {recState==="preview" && voiceUrl ? (
              <div className="p-3 border-t border-border dark:border-neutral-800 flex items-center gap-2 bg-surface dark:bg-neutral-900">
                <div className="flex-1 min-w-0"><VoiceNote src={voiceUrl} messageId="recording-preview" senderName={user?.full_name} avatarSrc={user?.avatar_url} mine /></div>
                <button className="btn-secondary text-xs" onClick={discardVoice}><Trash2 size={14}/> Delete</button>
                <button className="btn-primary text-xs" onClick={send} disabled={sending}><Send size={14}/> {sending?"Sending…":"Send"}</button>
              </div>
            ) : recState==="recording" || recState==="paused" ? (
              <div className="p-3 border-t border-border dark:border-neutral-800 flex items-center gap-3 bg-red-50 dark:bg-red-950/30">
                <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse"/>
                <span className="text-sm font-mono text-ink dark:text-white">{fmtDur(recSecs)} {recState==="paused"?"(paused)":""}</span>
                <button className="btn-secondary text-xs" onClick={pauseResume}>{recState==="paused"?<><Play size={14}/> Resume</>:<><Pause size={14}/> Pause</>}</button>
                <button className="btn-primary text-xs bg-red-600" onClick={stopRec}><Square size={14}/> Stop</button>
                <button className="btn-secondary text-xs" onClick={()=>{stopRec(); setTimeout(discardVoice,300);}}>Cancel</button>
              </div>
            ) : (
              <div className="p-3 border-t border-border dark:border-neutral-800 bg-surface dark:bg-neutral-900 relative">
                {showEmoji && <div className="absolute bottom-16 left-3 bg-surface dark:bg-neutral-800 border border-border dark:border-neutral-700 rounded-xl shadow-lg p-2 grid grid-cols-8 gap-1 z-20">
                  {EMOJIS.map(e=><button key={e} className="text-xl p-1 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 rounded" onClick={()=>onTextChange(text+e)}>{e}</button>)}
                </div>}
                {showAttach && selected && <div className="absolute bottom-16 left-12 bg-surface dark:bg-neutral-800 border border-border dark:border-neutral-700 rounded-xl shadow-lg p-2 z-20 space-y-1 w-52">
                  <label className="flex items-center gap-2 text-sm p-2 rounded hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 cursor-pointer text-ink dark:text-white"><ImageIcon size={16}/> Photos (multiple)<input type="file" accept=".jpg,.jpeg,.png,.webp,image/*" multiple className="hidden" onChange={e=>addPending(e.target.files,"image")} /></label>
                  <label className="flex items-center gap-2 text-sm p-2 rounded hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 cursor-pointer text-ink dark:text-white"><Video size={16}/> Video<input type="file" accept=".mp4,.webm,.mov,video/*" className="hidden" onChange={e=>addPending(e.target.files,"video")} /></label>
                  <label className="flex items-center gap-2 text-sm p-2 rounded hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 cursor-pointer text-ink dark:text-white"><FileUp size={16}/> Document<input type="file" accept=".pdf,.doc,.docx,.txt,.md,.zip,.csv,.ppt,.pptx,.xls,.xlsx" className="hidden" onChange={e=>addPending(e.target.files,"document")} /></label>
                  <label className="flex items-center gap-2 text-sm p-2 rounded hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 cursor-pointer text-ink dark:text-white"><Mic size={16}/> Audio file<input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm" className="hidden" onChange={e=>{ if(e.target.files?.length){ const f=e.target.files[0]; setPending(p=>[...p,{file:f,kind:"audio",progress:0}]); setShowAttach(false);} }} /></label>
                  <div className="border-t border-border dark:border-neutral-700 my-1"/>
                  <button type="button" className="w-full flex items-center gap-2 text-sm p-2 rounded hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white" onClick={()=>openCamera("photo")}><Camera size={16}/> Camera — take photo</button>
                  <button type="button" className="w-full flex items-center gap-2 text-sm p-2 rounded hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-surface/10 text-ink dark:text-white" onClick={()=>openCamera("video")}><Video size={16}/> Record video</button>
                </div>}
                <div className="flex gap-1.5 items-end">
                  <button className="p-2.5 text-muted hover:text-ink shrink-0" onClick={()=>{setShowEmoji(!showEmoji); setShowAttach(false);}} disabled={!selected} aria-label="Emoji"><Smile size={20}/></button>
                  <button className="p-2.5 text-muted hover:text-ink shrink-0" onClick={()=>{setShowAttach(!showAttach); setShowEmoji(false);}} disabled={!selected} aria-label="Attach"><Paperclip size={20}/></button>
                  <button className="p-2.5 text-muted hover:text-ink shrink-0" onClick={()=>openCamera("photo")} disabled={!selected} aria-label="Open camera" title="Take photo / record video"><Camera size={20}/></button>
                  <textarea ref={textareaRef} rows={1} className="input flex-1 resize-none overflow-y-auto dark:bg-neutral-800 dark:text-white" style={{maxHeight:140}} placeholder={selected?"Type a message…":"Select a conversation first"} value={text}
                    onChange={e=>{onTextChange(e.target.value); autoGrow();}} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault(); send();}}} disabled={!selected} aria-label="Message" />
                  {text.trim() || pending.length ? (
                    <button className="btn-primary shrink-0" onClick={send} disabled={!selected||sending} aria-label="Send">{sending?"…":<Send size={18}/>}</button>
                  ) : (
                    <button className="btn-primary shrink-0" onClick={startRec} disabled={!selected} aria-label="Record voice note" title="Record voice note"><Mic size={18}/></button>
                  )}
                </div>
                <p className="text-[11px] text-muted mt-1">Images, video, documents up to {MAX_MB}MB. Voice notes record with your microphone (no continuous tracking).</p>
              </div>
            )}
          </div>

          {/* Right info (desktop) */}
          {selected && showInfo && (
            <div className="absolute right-0 top-0 bottom-0 w-[300px] max-w-[85vw] bg-surface dark:bg-neutral-900 border-l border-border dark:border-neutral-800 shadow-2xl z-30 overflow-y-auto p-4 ri-pop-in">
              <div className="flex items-center justify-between mb-2"><h3 className="font-semibold text-ink dark:text-white text-sm">Conversation info</h3><button className="p-1 text-muted hover:text-ink" onClick={()=>setShowInfo(false)} aria-label="Close information"><X size={16}/></button></div>
              <p className="text-xs text-muted mb-1">{displayName(selected)} · {selected.type}</p>
              {selected.description && <p className="text-xs text-ink dark:text-neutral-200 mb-2">{selected.description}</p>}
              {(selected.is_admin || selected.created_by===user?.id) && selected.type==="group" && (
                <div className="flex gap-2 mb-3">
                  <select className="input !py-1.5 text-xs dark:bg-neutral-800 dark:text-white" value={addMemberId} onChange={e=>setAddMemberId(e.target.value)}>
                    <option value="">Add member…</option>
                    {users.filter(u=>u.id!==user?.id && !selected.members?.some(m=>m.user_id===u.id)).map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}
                  </select>
                  <button className="btn-secondary text-xs shrink-0" onClick={addMember} disabled={!addMemberId}>Add</button>
                </div>)}
              <p className="text-xs font-medium text-muted uppercase mb-1">Participants ({selected.members?.length||0})</p>
              <div className="space-y-2">
                {(selected.members||[]).map(m=>(
                  <div key={m.user_id} className="flex items-center gap-2 text-sm text-ink dark:text-white">
                    <Avatar name={m.full_name||"Member"} src={m.avatar_url} size={28}/>
                    <span className="flex-1 truncate">{m.full_name||m.user_id.slice(0,8)} {m.user_id===selected.created_by?"(creator)":""} {m.is_admin&&m.user_id!==selected.created_by?"· admin":""}</span>
                    {m.is_online && <span className="w-2 h-2 rounded-full bg-green-500 shrink-0"/>}
                    {(selected.is_admin || selected.created_by===user?.id) && selected.type==="group" && m.user_id!==user?.id && (<>
                      <button className="text-[11px] text-primary hover:underline shrink-0" onClick={()=>toggleMemberAdmin(m.user_id, m.is_admin)}>{m.is_admin?"Unadmin":"Make admin"}</button>
                      <button className="text-[11px] text-red-600 hover:underline shrink-0" onClick={()=>removeMember(m.user_id)}>Remove</button>
                    </>)}
                  </div>))}
              </div>
            </div>
          )}
        </div>
      </div>
      {msgMenuFor && msgMenuPos && (() => { const m = messages.find(x => x.id === msgMenuFor); if (!m) return null; const mine = m.sender_id === user?.id; return (
        <div role="menu" aria-label="Message options" onClick={e => e.stopPropagation()}
          style={{ position: "fixed", left: msgMenuPos.x, top: msgMenuPos.y, width: 192 }}
          className="z-[70] bg-surface dark:bg-neutral-800 border border-border dark:border-neutral-700 rounded-xl shadow-2xl py-1 text-sm ri-pop-in">
          {mine && <button role="menuitem" className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 text-ink dark:text-white flex gap-2 items-center" onClick={() => startEdit(m)}><Pencil size={14} /> Edit message</button>}
          <button role="menuitem" className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 text-ink dark:text-white flex gap-2 items-center" onClick={() => { setMsgMenuFor(null); copyMsg(m); }}><Copy size={14} /> Copy message</button>
          <button role="menuitem" className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 text-ink dark:text-white flex gap-2 items-center" onClick={() => { setMsgMenuFor(null); setReplyTo(m); }}><Reply size={14} /> Reply</button>
          <button role="menuitem" className="w-full text-left px-3 py-2 hover:bg-black/5 dark:hover:bg-surface/10 dark:hover:bg-white/10 text-ink dark:text-white flex gap-2 items-center" onClick={() => { setMsgMenuFor(null); pinMsg(m); }}><Pin size={14} /> {m.is_pinned ? "Unpin message" : "Pin message"}</button>
          {mine && <button role="menuitem" className="w-full text-left px-3 py-2 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 flex gap-2 items-center" onClick={() => requestDelete(m)}><Trash2 size={14} /> Delete message</button>}
        </div>); })()}
      {deleteTarget && (
        <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Delete message" onClick={()=>{ if(!deleting) setDeleteTarget(null); }}>
          <div className="bg-surface dark:bg-neutral-900 rounded-2xl max-w-sm w-full shadow-xl p-5 ri-pop-in" onClick={e=>e.stopPropagation()}>
            <h3 className="font-semibold text-ink dark:text-white text-base">Delete this message?</h3>
            {deleteTarget.content && <p className="text-sm text-muted mt-2 line-clamp-3">“{deleteTarget.content.slice(0,160)}”</p>}
            <p className="text-sm text-muted mt-1">This will delete the message for everyone in this conversation. This can&apos;t be undone.</p>
            <div className="flex justify-end gap-2 mt-4">
              <button className="btn-secondary text-sm" onClick={()=>setDeleteTarget(null)} disabled={deleting}>Cancel</button>
              <button className="btn-primary text-sm bg-red-600 hover:bg-red-700" onClick={confirmDelete} disabled={deleting}>{deleting?"Deleting…":"Delete"}</button>
            </div>
          </div>
        </div>
      )}
      <CameraCapture open={cameraOpen} initialMode={cameraMode} onClose={()=>setCameraOpen(false)} onSend={onCameraSend} />
      <GroupCreateModal open={showGroupForm} users={users} currentUserId={user?.id}
        onClose={()=>setShowGroupForm(false)}
        onCreated={async (c) => { setShowGroupForm(false); await loadConversations(); setSelected(c); router.replace(`/dashboard/messages?c=${c.id}`); }} />
      {lightbox && <div className="fixed inset-0 z-[80] bg-black/90 flex items-center justify-center p-4" onClick={()=>setLightbox(null)}>
        <img src={lightbox} className="max-h-[92vh] max-w-full rounded-lg" alt="Full-screen image"/>
        <button className="absolute top-4 right-4 text-white" aria-label="Close"><X size={28}/></button>
      </div>}
    </DashboardShell>
  );
}
export default function MessagesPage(){ return <Suspense fallback={<DashboardShell flush><div className="card-pad text-muted">Loading…</div></DashboardShell>}><MessagesContent/></Suspense>; }
