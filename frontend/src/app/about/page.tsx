import Link from "next/link";
import { BrandLockup } from "@/components/brand/BrandLogo";

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-bg">
      <header className="bg-surface border-b border-border">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link href="/" className="flex min-w-0 items-center" aria-label="Rising Innovators Hub home"><BrandLockup className="min-w-0" markClassName="h-9 w-9" nameClassName="font-semibold text-ink truncate" /></Link>
          <div className="flex gap-3"><Link href="/login" className="btn-secondary">Log in</Link><Link href="/register" className="btn-primary">Join</Link></div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-16">
        <h1 className="text-3xl font-semibold text-ink">About Rising Innovators Hub</h1>
        <p className="text-muted mt-4 leading-relaxed">Rising Innovators Hub is a digital ecosystem for developers, learners, and innovators. It brings together learning, attendance, assignments, project collaboration, and community support in one secure platform.</p>
        <p className="text-muted mt-4 leading-relaxed">The platform is designed to help communities track real progress, build real projects, and support members with transparent feedback and collaboration tools.</p>
      </main>
    </div>
  );
}
