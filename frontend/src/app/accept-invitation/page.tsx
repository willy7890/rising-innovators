"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { Eye, EyeOff } from "lucide-react";

function AcceptInvitationContent() {
  const sp = useSearchParams();
  const router = useRouter();
  const token = sp.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const submit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setMsg(null);
    if (!token) { setMsg({ type: "err", text: "Invitation token is missing." }); return; }
    if (password.length < 8) { setMsg({ type: "err", text: "Password must be at least 8 characters." }); return; }
    if (password !== confirm) { setMsg({ type: "err", text: "Passwords do not match." }); return; }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>("/auth/accept-invitation", {
        method: "POST",
        body: JSON.stringify({ token, new_password: password }),
      });
      setMsg({ type: "ok", text: res.message || "Invitation accepted. You can now log in." });
      setTimeout(() => router.push("/login"), 1200);
    } catch (e: any) {
      const text = e?.message || "Failed to accept invitation.";
      setMsg({ type: "err", text });
    } finally {
      setLoading(false);
    }
  };

  const isNetworkError = msg?.type === "err" && msg.text.toLowerCase().includes("unable to connect");

  return (
    <main className="min-h-screen bg-bg flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md card-pad">
        <div className="mb-6">
          <p className="text-sm font-medium text-primary">Rising Innovators Hub</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink">Accept your invitation</h1>
          <p className="mt-2 text-sm text-muted">Set your password to activate your member account. This invitation link can only be used once.</p>
        </div>

        {msg && (
          <div className={`mb-4 p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>
            <p>{msg.text}</p>
            {isNetworkError && (
              <button type="button" className="btn-secondary mt-2 text-xs" onClick={() => submit()} disabled={loading}>
                {loading ? "Retrying..." : "Retry"}
              </button>
            )}
          </div>
        )}

        {!token ? (
          <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg p-3">Invalid invitation link (missing token).</div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">New password</label>
              <div className="relative">
                <input className="input pr-10" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} disabled={loading} />
                <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" onClick={() => setShow(!show)} aria-label="Toggle password visibility">
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div>
              <label className="label">Confirm password</label>
              <input className="input" type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} disabled={loading} />
            </div>
            <button className="btn-primary w-full" type="submit" disabled={loading}>{loading ? "Activating..." : "Activate account"}</button>
          </form>
        )}

        <p className="mt-5 text-sm text-muted">Already have an account? <Link href="/login" className="text-primary font-medium hover:underline">Log in</Link></p>
      </div>
    </main>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-bg flex items-center justify-center px-4"><div className="text-muted">Loading...</div></main>}>
      <AcceptInvitationContent />
    </Suspense>
  );
}
