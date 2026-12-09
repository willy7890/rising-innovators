"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { AuthAlert, AuthCardPage } from "@/components/auth/AuthCardPage";

function ResetPasswordInner() {
  const params = useSearchParams();
  const [token, setToken] = useState(params.get("token") || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setMsg(null);
    if (password !== confirm) {
      setErr("Passwords do not match. Please re-enter your new password.");
      return;
    }
    setLoading(true);
    try {
      await apiFetch("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, new_password: password }) });
      setMsg("Password reset successful. You can now log in.");
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };
  return (
    <AuthCardPage
      eyebrow="Reset password"
      title="Set a new password"
      subtitle="Choose a new password for your account — at least 8 characters long."
    >
      <div className="space-y-4">
        {msg && <AuthAlert kind="success">{msg}</AuthAlert>}
        {err && <AuthAlert kind="error">{err}</AuthAlert>}
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label" htmlFor="reset-token">Reset token</label>
            <input id="reset-token" className="input h-[52px] rounded-2xl text-[15px]" value={token} onChange={e => setToken(e.target.value)} required />
          </div>
          <div>
            <label className="label" htmlFor="reset-password">New password</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none" aria-hidden="true">
                <KeyRound size={17} />
              </span>
              <input
                id="reset-password"
                className="input h-[52px] rounded-2xl pl-11 pr-12 text-[15px]"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                minLength={8}
              />
              <button
                type="button"
                onClick={() => setShow(s => !s)}
                aria-label={show ? "Hide password" : "Show password"}
                aria-pressed={show}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center rounded-xl text-muted hover:text-primary hover:bg-primary/10 transition-colors"
              >
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="reset-confirm">Confirm new password</label>
            <input
              id="reset-confirm"
              className="input h-[52px] rounded-2xl text-[15px]"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Re-enter your new password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              required
              minLength={8}
            />
          </div>
          <button className="btn-primary w-full h-[52px] rounded-2xl text-[15px] font-bold shadow-lg shadow-green-900/20 transition-transform hover:-translate-y-0.5 active:scale-[0.985] disabled:opacity-70" type="submit" disabled={loading} aria-busy={loading}>
            {loading ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Resetting…
              </>
            ) : (
              "Reset password"
            )}
          </button>
        </form>
        <Link href="/login" className="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:text-primary-dark hover:underline underline-offset-4">
          <ArrowLeft size={15} aria-hidden="true" /> Back to login
        </Link>
      </div>
    </AuthCardPage>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<div className="min-h-screen bg-bg flex items-center justify-center text-muted">Loading...</div>}><ResetPasswordInner /></Suspense>;
}
