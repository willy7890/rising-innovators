"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Mail } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { AuthAlert, AuthCardPage } from "@/components/auth/AuthCardPage";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setMsg(null); setLoading(true);
    try {
      await apiFetch("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
      setMsg("If the email exists, a reset link was generated. In development, check the backend console for the reset token/link.");
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };
  return (
    <AuthCardPage
      eyebrow="Forgot password"
      title="Reset your password"
      subtitle="Enter the email address you signed up with and we'll generate a password reset link for you."
    >
      <div className="space-y-4">
        {msg && <AuthAlert kind="success">{msg}</AuthAlert>}
        {err && <AuthAlert kind="error">{err}</AuthAlert>}
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label" htmlFor="forgot-email">Email address</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none" aria-hidden="true">
                <Mail size={17} />
              </span>
              <input
                id="forgot-email"
                className="input h-[52px] rounded-2xl pl-11 text-[15px]"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
            </div>
          </div>
          <button className="btn-primary w-full h-[52px] rounded-2xl text-[15px] font-bold shadow-lg shadow-green-900/20 transition-transform hover:-translate-y-0.5 active:scale-[0.985] disabled:opacity-70" type="submit" disabled={loading} aria-busy={loading}>
            {loading ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Sending…
              </>
            ) : (
              "Send reset link"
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
