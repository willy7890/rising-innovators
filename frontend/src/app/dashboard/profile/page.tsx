"use client";

import { useEffect, useRef, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, API_BASE, fileUrl, getToken } from "@/lib/api";
import { Avatar } from "@/components/ui/Avatar";
import { Camera, Trash2, Upload } from "lucide-react";

const MAX_AVATAR_MB = 5;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

async function centerCropToSquare(file: File): Promise<Blob> {
  // Load image
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("Failed to load image"));
    i.src = dataUrl;
  });
  const size = Math.min(img.width, img.height);
  const sx = Math.floor((img.width - size) / 2);
  const sy = Math.floor((img.height - size) / 2);
  const outSize = Math.min(512, size); // reasonable avatar size
  const canvas = document.createElement("canvas");
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  ctx.drawImage(img, sx, sy, size, size, 0, 0, outSize, outSize);
  const type = file.type === "image/png" ? "image/png" : "image/webp";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  if (!blob) throw new Error("Failed to process image");
  return blob;
}

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [form, setForm] = useState({ full_name: "", headline: "", bio: "", skills: "", interests: "", location: "", website: "", github_username: "", linkedin_url: "" });
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [avatarMsg, setAvatarMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user) {
      setForm({
        full_name: user.full_name || "",
        headline: user.profile?.headline || "",
        bio: user.profile?.bio || "",
        skills: user.profile?.skills || "",
        interests: user.profile?.interests || "",
        location: user.profile?.location || "",
        website: user.profile?.website || "",
        github_username: user.profile?.github_username || "",
        linkedin_url: user.profile?.linkedin_url || "",
      });
    }
  }, [user]);

  useEffect(() => {
    return () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); };
  }, [avatarPreview]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setMsg(null);
    try {
      await apiFetch("/users/me", { method: "PATCH", body: JSON.stringify(form) });
      await refreshUser();
      setMsg({ type: "ok", text: "Profile updated." });
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setSaving(false); }
  };

  const onAvatarSelect = (file: File | null) => {
    setAvatarMsg(null);
    if (!file) return;
    if (!ALLOWED.includes(file.type)) {
      setAvatarMsg({ type: "err", text: "Only JPG, PNG, and WEBP images are allowed." });
      return;
    }
    if (file.size > MAX_AVATAR_MB * 1024 * 1024) {
      setAvatarMsg({ type: "err", text: "Image is too large. Maximum size is 5 MB." });
      return;
    }
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const uploadAvatar = async () => {
    if (!avatarFile) return;
    setUploading(true); setAvatarMsg(null);
    try {
      const cropped = await centerCropToSquare(avatarFile);
      const fd = new FormData();
      const ext = cropped.type === "image/png" ? "png" : "webp";
      fd.append("file", new File([cropped], `avatar.${ext}`, { type: cropped.type }));
      const token = getToken();
      const res = await fetch(`${API_BASE}/users/me/avatar`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Avatar upload failed");
      }
      await refreshUser();
      setAvatarFile(null);
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview(null);
      if (fileRef.current) fileRef.current.value = "";
      setAvatarMsg({ type: "ok", text: "Profile picture updated." });
    } catch (e: any) {
      setAvatarMsg({ type: "err", text: e.message || "Upload failed" });
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    if (!confirm("Remove your profile picture?")) return;
    setUploading(true); setAvatarMsg(null);
    try {
      await apiFetch("/users/me/avatar", { method: "DELETE" });
      await refreshUser();
      setAvatarFile(null);
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview(null);
      if (fileRef.current) fileRef.current.value = "";
      setAvatarMsg({ type: "ok", text: "Profile picture removed." });
    } catch (e: any) {
      setAvatarMsg({ type: "err", text: e.message });
    } finally {
      setUploading(false);
    }
  };

  return (
    <DashboardShell title="My Profile">
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="card-pad">
          <div className="flex items-start gap-4">
            <div className="relative">
              <Avatar name={user?.full_name} src={avatarPreview ? null : user?.avatar_url} size={72} />
              {avatarPreview && <img src={avatarPreview} alt="Preview" className="absolute inset-0 w-[72px] h-[72px] rounded-full object-cover border border-border" />}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-primary text-white flex items-center justify-center shadow hover:bg-primary-hover"
                title="Change photo"
              >
                <Camera size={15} />
              </button>
            </div>
            <div className="min-w-0">
              <h2 className="font-semibold text-ink truncate">{user?.full_name}</h2>
              <p className="text-sm text-muted truncate">{user?.email}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {user?.roles?.map(r => <span key={r} className="badge-green">{r}</span>)}
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-3">
            <div>
              <p className="text-sm font-medium text-ink">Profile picture</p>
              <p className="text-xs text-muted mt-1">JPG, PNG or WEBP. Max 5MB. Images are center-cropped to a square avatar.</p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => onAvatarSelect(e.target.files?.[0] || null)}
            />
            {avatarFile && (
              <div className="text-xs text-muted bg-bg border border-border rounded-lg p-2">
                Selected: <span className="text-ink">{avatarFile.name}</span> ({(avatarFile.size / 1024 / 1024).toFixed(2)} MB)
              </div>
            )}
            {avatarMsg && <div className={`p-2 rounded-lg text-xs border ${avatarMsg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{avatarMsg.text}</div>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary text-xs" onClick={() => fileRef.current?.click()} disabled={uploading}>
                <Upload size={14} /> Choose photo
              </button>
              <button type="button" className="btn-primary text-xs" onClick={uploadAvatar} disabled={!avatarFile || uploading}>
                {uploading ? "Uploading..." : "Save photo"}
              </button>
              {user?.avatar_url && (
                <button type="button" className="btn-secondary text-xs text-red-600" onClick={removeAvatar} disabled={uploading}>
                  <Trash2 size={14} /> Remove
                </button>
              )}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-border text-sm text-muted space-y-1">
            <p>Verified: {user?.is_verified ? "Yes" : "No"}</p>
            <p>Approved: {user?.is_approved ? "Yes" : "Pending"}</p>
          </div>
        </div>

        <form onSubmit={save} className="card-pad lg:col-span-2 space-y-4">
          <h3 className="font-semibold text-ink">Profile details</h3>
          {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}
          <div className="grid md:grid-cols-2 gap-4">
            <div><label className="label">Full name</label><input className="input" value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} /></div>
            <div><label className="label">Headline</label><input className="input" value={form.headline} onChange={e => setForm({ ...form, headline: e.target.value })} placeholder="e.g. Backend Developer" /></div>
          </div>
          <div><label className="label">Bio</label><textarea className="input min-h-[100px]" value={form.bio} onChange={e => setForm({ ...form, bio: e.target.value })} /></div>
          <div className="grid md:grid-cols-2 gap-4">
            <div><label className="label">Skills (comma-separated)</label><input className="input" value={form.skills} onChange={e => setForm({ ...form, skills: e.target.value })} placeholder="Python, FastAPI, React" /></div>
            <div><label className="label">Interests</label><input className="input" value={form.interests} onChange={e => setForm({ ...form, interests: e.target.value })} /></div>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div><label className="label">Location</label><input className="input" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} /></div>
            <div><label className="label">GitHub username</label><input className="input" value={form.github_username} onChange={e => setForm({ ...form, github_username: e.target.value })} /></div>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div><label className="label">Website</label><input className="input" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} /></div>
            <div><label className="label">LinkedIn URL</label><input className="input" value={form.linkedin_url} onChange={e => setForm({ ...form, linkedin_url: e.target.value })} /></div>
          </div>
          <button className="btn-primary" type="submit" disabled={saving}>{saving ? "Saving..." : "Save profile"}</button>
        </form>
      </div>
    </DashboardShell>
  );
}
