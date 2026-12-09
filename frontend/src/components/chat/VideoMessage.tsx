"use client";
import { useRef, useState } from "react";
import { Play } from "lucide-react";

function fmt(s: number) { if (!isFinite(s) || s < 0) return "0:00"; const m = Math.floor(s/60), x = Math.floor(s%60); return `${m}:${String(x).padStart(2,"0")}`; }

export function VideoMessage({ src, fileName }: { src: string; fileName?: string }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [dur, setDur] = useState(0);
  const [error, setError] = useState(false);
  const play = async () => { const v = ref.current; if (!v) return; try { await v.play(); setPlaying(true); } catch { setError(true); } };
  return (
    <div className="relative w-[250px] max-w-full rounded-xl overflow-hidden bg-black">
      <video ref={ref} src={src} preload="metadata" playsInline muted={!playing ? true : false}
        controls={playing}
        onLoadedMetadata={(e) => { setDur(e.currentTarget.duration); try { e.currentTarget.currentTime = Math.min(0.5, (e.currentTarget.duration || 1) / 10); } catch {} }}
        onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} onError={() => setError(true)}
        className="w-full max-h-[300px] object-contain" />
      {!playing && !error && (
        <button type="button" onClick={play} aria-label="Play video" className="absolute inset-0 flex items-center justify-center bg-black/25 hover:bg-black/35 transition-colors">
          <span className="w-12 h-12 rounded-full bg-black/60 text-white flex items-center justify-center"><Play size={20} className="ml-0.5"/></span>
        </button>
      )}
      {error && <p className="absolute inset-0 flex items-center justify-center text-white text-xs bg-black/60 px-3 text-center">Video unavailable</p>}
      {!!dur && !playing && <span className="absolute bottom-1.5 right-1.5 bg-black/65 text-white text-[10px] rounded px-1.5 py-0.5 tabular-nums">{fmt(dur)}</span>}
      {fileName && playing === false && <span className="sr-only">{fileName}</span>}
    </div>
  );
}
