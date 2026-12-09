"use client";
import { useEffect, useRef, useState } from "react";
import { Play, Pause } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";

function fmt(s: number) { if (!isFinite(s) || s < 0) return "0:00"; const m = Math.floor(s/60), x = Math.floor(s%60); return `${m}:${String(x).padStart(2,"0")}`; }
function fallbackBars(n = 32) {
  // Smooth placeholder used only when audio decoding is unavailable (not measured data).
  return Array.from({ length: n }, (_, i) => 0.45 + 0.3 * Math.abs(Math.sin(i * 0.55)) );
}

export function VoiceNote({ src, messageId, senderName, avatarSrc, mine }: {
  src: string; messageId: string; senderName?: string; avatarSrc?: string | null; mine?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState(false);
  const [bars, setBars] = useState<number[]>(() => fallbackBars());
  const [measured, setMeasured] = useState(false);

  // Try to generate waveform from the actual audio; fall back to seeded visual bars.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cached = localStorage.getItem(`vn-wave-${messageId}`);
        if (cached) { const peaks = JSON.parse(cached); if (Array.isArray(peaks) && peaks.length) { setBars(peaks); setMeasured(true); return; } }
      } catch {}
      try {
        const res = await fetch(src); if (!res.ok) throw new Error("unavailable");
        const buf = await res.arrayBuffer();
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        ctx.close().catch(()=>{});
        const data = decoded.getChannelData(0);
        const n = 32, block = Math.max(1, Math.floor(data.length / n)), peaks: number[] = [];
        for (let i = 0; i < n; i++) {
          let max = 0; const start = i * block;
          for (let j = 0; j < block; j += Math.max(1, Math.floor(block / 60))) { const v = Math.abs(data[start + j] || 0); if (v > max) max = v; }
          peaks.push(0.18 + max * 0.82);
        }
        if (!cancelled && peaks.some(p => p > 0.2)) { setBars(peaks); setMeasured(true); try { localStorage.setItem(`vn-wave-${messageId}`, JSON.stringify(peaks)); } catch {} }
      } catch { /* fallback bars remain; title notes they are decorative */ }
    })();
    return () => { cancelled = true; };
  }, [src]);

  // Only one voice note plays at a time
  useEffect(() => {
    const h = (e: any) => { if (e.detail !== messageId) { audioRef.current?.pause(); setPlaying(false); } };
    window.addEventListener("ri-voice-play", h);
    return () => window.removeEventListener("ri-voice-play", h);
  }, [messageId]);

  const toggle = async () => {
    const a = audioRef.current; if (!a || error) return;
    if (playing) { a.pause(); setPlaying(false); }
    else { window.dispatchEvent(new CustomEvent("ri-voice-play", { detail: messageId })); try { a.playbackRate = speed; await a.play(); setPlaying(true); } catch { setError(true); } }
  };
  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = audioRef.current; if (!a || !dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dur;
  };
  const cycleSpeed = () => {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next); if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const progress = dur > 0 ? cur / dur : 0;
  return (
    <div className="flex items-center gap-2.5 min-w-[230px] max-w-[320px]" title={measured ? "Waveform from audio" : "Waveform visualization"}>
      <Avatar name={senderName || "Member"} src={avatarSrc} size={36} className="shrink-0 rounded-full" />
      <audio ref={audioRef} src={src} preload="metadata"
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
        onTimeUpdate={(e) => setCur(e.currentTarget.currentTime)}
        onEnded={() => { setPlaying(false); setCur(0); }}
        onError={() => setError(true)} />
      {error ? (
        <span className="text-xs opacity-80">🎤 Audio unavailable</span>
      ) : (
        <>
          <button type="button" onClick={toggle} aria-label={playing ? "Pause voice note" : "Play voice note"}
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-sm ${mine ? "bg-surface text-primary" : "bg-primary text-white dark:bg-primary"}`}>
            {playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-end gap-[2px] h-8 cursor-pointer" onClick={seek} role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)}>
              {bars.map((b, i) => (
                <span key={i} className={`w-[3px] rounded-full ${i / bars.length <= progress ? "bg-primary" : mine ? "bg-surface/50" : "bg-neutral-400 dark:bg-neutral-500"}`}
                  style={{ height: `${Math.max(14, Math.round(b * 100))}%` }} />
              ))}
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[11px] tabular-nums opacity-90">{fmt(playing || cur > 0 ? cur : dur)}</span>
              <button type="button" onClick={cycleSpeed} className="text-[11px] font-semibold opacity-80 hover:opacity-100" title="Playback speed">{speed}×</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
