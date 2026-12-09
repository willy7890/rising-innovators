import Link from "next/link";
import { ArrowRight, Users, CalendarCheck, BookOpen, FolderGit2, MessageSquare, ShieldCheck } from "lucide-react";
import { BrandLockup } from "@/components/brand/BrandLogo";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link href="/" className="flex min-w-0 items-center" aria-label="Rising Innovators Hub home">
            <BrandLockup className="min-w-0" markClassName="h-9 w-9" nameClassName="font-semibold text-ink truncate" />
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/login" className="btn-secondary">Log in</Link>
            <Link href="/register" className="btn-primary">Join the Hub</Link>
          </div>
        </div>
      </header>

      <main>
        <section className="bg-bg border-b border-border">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-20 lg:py-28">
            <div className="max-w-3xl">
              <p className="inline-flex items-center rounded-full bg-primary-light text-primary px-3 py-1 text-sm font-medium mb-6">
                The home for builders and innovators
              </p>
              <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-ink leading-tight">
                Learn, build, and grow with the <span className="text-primary">Rising Innovators</span> community.
              </h1>
              <p className="mt-6 text-lg text-muted max-w-2xl">
                A centralized hub for attendance, learning, project collaboration, mentorship, and real community progress. Built for teams that want to turn ideas into real impact.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/register" className="btn-primary px-6 py-3">
                  Get started <ArrowRight size={16} />
                </Link>
                <Link href="/projects" className="btn-secondary px-6 py-3">Explore projects</Link>
              </div>
            </div>
          </div>
        </section>

        <section className="py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl font-semibold text-ink">Everything your innovation community needs</h2>
              <p className="mt-2 text-muted">From sessions and assignments to real project collaboration — in one professional workspace.</p>
            </div>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                { icon: Users, title: "Community & Profiles", desc: "Discover innovators, share skills, and build meaningful connections." },
                { icon: CalendarCheck, title: "Attendance Tracking", desc: "GPS and QR-based check-ins with verified session records." },
                { icon: BookOpen, title: "Learning & Assignments", desc: "Receive tasks, submit work, and get structured feedback." },
                { icon: FolderGit2, title: "Project Collaboration", desc: "Create projects, link repositories, and invite collaborators." },
                { icon: MessageSquare, title: "Real-time Messaging", desc: "Communicate with the community and project teams instantly." },
                { icon: ShieldCheck, title: "Trusted Administration", desc: "Role-based access, audit logs, and secure workflows." },
              ].map((f) => {
                const Icon = f.icon;
                return (
                  <div key={f.title} className="card-pad">
                    <div className="w-10 h-10 rounded-lg bg-primary-light text-primary flex items-center justify-center mb-4">
                      <Icon size={20} />
                    </div>
                    <h3 className="font-semibold text-ink">{f.title}</h3>
                    <p className="mt-2 text-sm text-muted leading-relaxed">{f.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="py-16 bg-bg border-y border-border">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div>
              <h2 className="text-2xl font-semibold text-ink">Ready to build with your community?</h2>
              <p className="mt-2 text-muted">Join Rising Innovators Hub and start tracking real progress.</p>
            </div>
            <Link href="/register" className="btn-primary px-6 py-3">Create your account</Link>
          </div>
        </section>
      </main>

      <footer className="py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted">
          <p>© {new Date().getFullYear()} Rising Innovators Hub. All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/projects" className="hover:text-ink">Projects</Link>
            <Link href="/login" className="hover:text-ink">Login</Link>
            <Link href="/register" className="hover:text-ink">Register</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
