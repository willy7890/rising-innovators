"use client";
import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BrandLockup } from "@/components/brand/BrandLogo";

type Props = {
  eyebrow: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
};

/** Premium centered shell shared by the secondary auth pages
 *  (forgot password, reset password, verify email). */
export function AuthCardPage({ eyebrow, title, subtitle, children }: Props) {
  return (
    <main
      className="relative min-h-dvh flex items-center justify-center px-4 py-10 overflow-hidden"
      style={{
        background:
          "radial-gradient(ellipse 80% 55% at 50% -10%, rgba(34,197,94,0.35), transparent 60%), linear-gradient(160deg, #0a3d1e 0%, #062b16 52%, #03170b 100%)",
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -right-24 w-96 h-96 rounded-full blur-3xl opacity-40"
        style={{ background: "radial-gradient(circle, rgba(74,222,128,0.5), transparent 65%)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-36 -left-24 w-96 h-96 rounded-full blur-3xl opacity-30"
        style={{ background: "radial-gradient(circle, rgba(16,185,129,0.55), transparent 65%)" }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-24 right-[14%] w-40 h-40 rounded-full border border-white/15 hidden sm:block"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-28 left-[10%] w-3 h-3 rounded-full bg-green-300 shadow-[0_0_18px_rgba(74,222,128,0.9)] hidden sm:block"
      />

      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      <section className="relative z-10 w-full max-w-md rounded-[26px] border border-white/50 dark:border-white/15 bg-white/95 dark:bg-[#0d2014]/95 backdrop-blur-xl shadow-auth p-7 sm:p-9 text-ink animate-[authCardIn_.7s_cubic-bezier(.22,1,.36,1)_both]">
        <div className="mb-6">
          <BrandLockup
            twoLine
            markClassName="h-11 w-11 shadow-lg shadow-green-900/30"
            nameClassName="font-display font-extrabold text-[15px]"
            subClassName="text-[10px] font-bold tracking-[0.38em] uppercase text-primary"
          />
        </div>

        <p className="text-[11px] font-extrabold tracking-[0.24em] uppercase text-primary mb-2">{eyebrow}</p>
        <h1 className="font-display text-[26px] leading-tight font-extrabold tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted leading-relaxed mt-2">{subtitle}</p>}

        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}

export function AuthAlert({ kind, children }: { kind: "error" | "success"; children: ReactNode }) {
  const Icon = kind === "error" ? AlertCircle : CheckCircle2;
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`flex items-start gap-2.5 text-[13px] leading-relaxed p-3.5 rounded-2xl border ${
        kind === "error"
          ? "bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-200 border-red-200 dark:border-red-400/30"
          : "bg-green-50 dark:bg-green-500/10 text-green-800 dark:text-green-100 border-green-200 dark:border-green-400/30"
      }`}
    >
      <Icon size={17} className="flex-none mt-0.5" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
