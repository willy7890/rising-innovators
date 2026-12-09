"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, Video, X, RefreshCw, Send, Square, Circle } from "lucide-react";

type Props = { open: boolean; initialMode?: "photo" | "video"; onClose: () => void; onSend: (file: File, caption: string) => void };

function pickVideoMime() {
  const cands = ["video/webm;codecs=vp9,opus", "video/webm", "video/mp4"];
  return cands.find(c => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) || "";
}
function fmt(s: number) { const m = Math.floor(s/60), x = s%60; return `${m}:${String(x).padStart(2,"0")}`; }

export function CameraCapture({ open, initialMode = "photo", onClose, onSend }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const [mode, setMode] = useState<"photo"|"video">(initialMode);
  const [error, setError] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [caption, setCaption] = useState("");

  const supported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

  const stopStream = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; };

  const startCamera = async (m: "photo" | "video") => {
    setError(null); setPhotoUrl(null); setPhotoFile(null); setPreviewUrl(null); setPreviewFile(null); setSecs(0);
    if (!supported) { setError("Live camera is not available in this browser. Use the file picker below — on mobile it opens your camera."); return; }
    try {
      stopStream();
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: m === "video" });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(()=>{}); }
    } catch {
      try { // retry without facingMode constraint (desktops)
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: m === "video" });
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(()=>{}); }
      } catch {
        setError("Camera access was denied or no camera is available. Use the file picker below — on mobile it opens your camera.");
      }
    }
  };

  useEffect(() => {
    if (!open) return;
    setMode(initialMode); setCaption("");
    startCamera(initialMode);
    return () => { stopStream(); clearInterval(timerRef.current); try{ recorderRef.current?.state !== "inactive" && recorderRef.current?.stop(); }catch{} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const switchMode = (m: "photo" | "video") => { if (recording) return; setMode(m); startCamera(m); };

  const takePhoto = () => {
    const v = videoRef.current; if (!v || !v.videoWidth) { setError("Camera is not ready yet."); return; }
    const canvas = document.createElement("canvas"); canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    ctx.drawImage(v, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const f = new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" });
      setPhotoFile(f); setPhotoUrl(URL.createObjectURL(f));
    }, "image/jpeg", 0.9);
  };

  const startVideo = () => {
    const stream = streamRef.current; if (!stream) return;
    const mime = pickVideoMime();
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = rec; chunksRef.current = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
    rec.onstop = () => {
      const type = rec.mimeType || "video/webm";
      const ext = type.includes("mp4") ? "mp4" : "webm";
      const f = new File(chunksRef.current, `video-${Date.now()}.${ext}`, { type });
      setPreviewFile(f); setPreviewUrl(URL.createObjectURL(f));
      clearInterval(timerRef.current);
    };
    rec.start(); setRecording(true); setSecs(0);
    timerRef.current = setInterval(() => setSecs(s => s + 1), 1000);
  };
  const stopVideo = () => { try{ recorderRef.current?.stop(); }catch{} setRecording(false); };

  const send = () => {
    const f = mode === "photo" ? photoFile : previewFile;
    if (!f) return;
    onSend(f, caption.trim()); onClose();
  };
  const retake = () => { setPhotoFile(null); setPhotoUrl(null); setPreviewFile(null); setPreviewUrl(null); setCaption(""); setSecs(0); };

  if (!open) return null;
  const hasCapture = mode === "photo" ? !!photoFile : !!previewFile;
  return (
    <div className="fixed inset-0 z-[85] bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Camera capture">
      <div className="bg-surface dark:bg-neutral-900 w-full max-w-lg rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[94vh] flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border dark:border-neutral-800">
          <div className="flex gap-2">
            <button className={`px-3 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 ${mode==="photo"?"bg-primary text-white":"bg-gray-100 dark:bg-neutral-800 text-ink dark:text-white"}`} onClick={() => switchMode("photo")}><Camera size={14}/> Photo</button>
            <button className={`px-3 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 ${mode==="video"?"bg-primary text-white":"bg-gray-100 dark:bg-neutral-800 text-ink dark:text-white"}`} onClick={() => switchMode("video")}><Video size={14}/> Video</button>
          </div>
          <button onClick={onClose} className="p-1.5 text-muted hover:text-ink dark:text-neutral-300" aria-label="Close camera"><X size={20}/></button>
        </div>

        <div className="relative bg-black aspect-[4/3] w-full">
          {hasCapture ? (
            mode === "photo" && photoUrl ? <img src={photoUrl} alt="Captured photo preview" className="w-full h-full object-contain"/>
            : previewUrl ? <video src={previewUrl} controls autoPlay muted loop playsInline className="w-full h-full object-contain"/>
            : null
          ) : (
            <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover"/>
          )}
          {recording && <div className="absolute top-3 left-3 flex items-center gap-2 bg-black/60 text-white rounded-full px-3 py-1 text-xs"><Circle size={10} className="fill-red-500 text-red-500 animate-pulse"/> REC {fmt(secs)}</div>}
          {error && <div className="absolute inset-x-3 bottom-3 bg-red-600/95 text-white text-xs rounded-lg px-3 py-2">{error}</div>}
        </div>

        {error && (
          <div className="px-4 py-3 space-y-2">
            <label className="btn-secondary w-full cursor-pointer justify-center text-sm">
              <Camera size={16}/> {mode==="photo" ? "Take / choose a photo" : "Record / choose a video"}
              <input type="file" className="hidden" accept={mode==="photo" ? "image/*" : "video/*"} capture="environment"
                onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (mode==="photo") { setPhotoFile(f); setPhotoUrl(URL.createObjectURL(f)); } else { setPreviewFile(f); setPreviewUrl(URL.createObjectURL(f)); } }} />
            </label>
            <p className="text-[11px] text-muted text-center">On mobile this opens your device camera.</p>
          </div>
        )}

        {hasCapture && (
          <div className="p-3 border-t border-border dark:border-neutral-800">
            <input className="input dark:bg-neutral-800 dark:text-white" placeholder="Add a caption (optional)" value={caption} onChange={e=>setCaption(e.target.value)} />
          </div>
        )}

        <div className="flex items-center justify-between px-4 py-3 border-t border-border dark:border-neutral-800">
          <button className="btn-secondary text-xs" onClick={hasCapture ? retake : onClose}><RefreshCw size={14}/> {hasCapture ? "Retake" : "Cancel"}</button>
          {!hasCapture && !error && (
            mode === "photo"
              ? <button className="w-14 h-14 rounded-full border-4 border-primary bg-surface dark:bg-neutral-900 flex items-center justify-center text-primary" onClick={takePhoto} aria-label="Take photo"><Camera size={22}/></button>
              : recording
                ? <button className="w-14 h-14 rounded-full bg-red-600 text-white flex items-center justify-center" onClick={stopVideo} aria-label="Stop recording"><Square size={20}/></button>
                : <button className="w-14 h-14 rounded-full border-4 border-red-500 bg-surface dark:bg-neutral-900 flex items-center justify-center text-red-500" onClick={startVideo} aria-label="Start video recording"><Circle size={20} className="fill-red-500"/></button>
          )}
          {hasCapture
            ? <button className="btn-primary text-sm" onClick={send}><Send size={16}/> Send</button>
            : <span className="w-[72px]"/>}
        </div>
      </div>
    </div>
  );
}
