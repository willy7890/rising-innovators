import Link from "next/link";
import { BrandLockup } from "@/components/brand/BrandLogo";

export default function PublicCommunityPage() {
  return (
    <div className="min-h-screen bg-bg">
      <header className="bg-surface border-b border-border">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link href="/" className="flex min-w-0 items-center" aria-label="Rising Innovators Hub home"><BrandLockup className="min-w-0" markClassName="h-9 w-9" nameClassName="font-semibold text-ink truncate" /></Link>
          <div className="flex gap-3"><Link href="/login" className="btn-secondary">Log in</Link><Link href="/register" className="btn-primary">Join</Link></div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-16">
        <h1 className="text-3xl font-semibold text-ink">Community</h1>
        <p className="text-muted mt-3">Rising Innovators Hub brings developers, learners, and builders together to ask questions, share knowledge, and collaborate on real projects.</p>
        <div className="mt-8 grid md:grid-cols-2 gap-6">
          <div className="card-pad">
            <h2 className="font-semibold text-ink">Ask & Answer</h2>
            <p className="text-sm text-muted mt-2">Get help from the community and share what you know.</p>
            <Link href="/register" className="btn-primary mt-4 inline-flex">Join to participate</Link>
          </div>
          <div className="card-pad">
            <h2 className="font-semibold text-ink">Build Together</h2>
            <p className="text-sm text-muted mt-2">Find collaborators and work on meaningful projects.</p>
            <Link href="/projects" className="btn-secondary mt-4 inline-flex">See projects</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
