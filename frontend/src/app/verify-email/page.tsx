"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { AuthCardPage } from "@/components/auth/AuthCardPage";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!token) return;
    setStatus("loading");
    apiFetch("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) })
      .then((res: any) => {
        setStatus("ok");
        setMessage(res?.message || "Email verified successfully.");
      })
      .catch((e: any) => {
        setStatus("error");
        setMessage(e.message || "Verification failed.");
      });
  }, [token]);

  return (
    <AuthCardPage
      eyebrow="Email verification"
      title="Verify your email"
      subtitle="Confirming your email address for your Rising Innovators Hub account."
    >
      <div className="text-center">
        {!token && (
          <p className="text-sm text-muted leading-relaxed">
            Missing verification token. Please check the link from your email and try again.
          </p>
        )}
        {status === "loading" && (
          <p className="flex items-center justify-center gap-2.5 text-sm text-muted" role="status">
            <Loader2 size={18} className="animate-spin text-primary" aria-hidden="true" />
            Verifying your email…
          </p>
        )}
        {status === "ok" && (
          <div className="flex flex-col items-center gap-3">
            <span className="w-14 h-14 rounded-full bg-green-50 dark:bg-green-500/15 border border-green-200 dark:border-green-400/30 inline-flex items-center justify-center text-primary" aria-hidden="true">
              <CheckCircle2 size={28} />
            </span>
            <p className="text-sm text-green-800 dark:text-green-100 leading-relaxed" role="status">{message}</p>
          </div>
        )}
        {status === "error" && (
          <div className="flex flex-col items-center gap-3">
            <span className="w-14 h-14 rounded-full bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-400/30 inline-flex items-center justify-center text-danger" aria-hidden="true">
              <AlertCircle size={28} />
            </span>
            <p className="text-sm text-red-700 dark:text-red-200 leading-relaxed" role="alert">{message}</p>
          </div>
        )}
        {status === "idle" && token && (
          <p className="flex items-center justify-center gap-2 text-sm text-muted">
            <MailCheck size={17} className="text-primary" aria-hidden="true" /> Preparing verification…
          </p>
        )}
        <div className="mt-7 flex justify-center gap-3">
          <Link href="/login" className="btn-primary rounded-full px-6">Go to login</Link>
          <Link href="/" className="btn-secondary rounded-full px-6">Home</Link>
        </div>
      </div>
    </AuthCardPage>
  );
}

export default function VerifyEmailPage() {
  return <Suspense fallback={<div className="min-h-screen bg-bg flex items-center justify-center text-muted">Loading...</div>}><VerifyEmailInner /></Suspense>;
}
