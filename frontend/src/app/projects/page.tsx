"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import type { Project } from "@/lib/types";
import { BrandLockup } from "@/components/brand/BrandLogo";

export default function PublicProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => { apiFetch<Project[]>("/projects/public").then(setProjects).catch(() => {}); }, []);
  return (
    <div className="min-h-screen bg-bg">
      <header className="bg-surface border-b border-border">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link href="/" className="flex min-w-0 items-center" aria-label="Rising Innovators Hub home"><BrandLockup className="min-w-0" markClassName="h-9 w-9" nameClassName="font-semibold text-ink truncate" /></Link>
          <div className="flex gap-3"><Link href="/login" className="btn-secondary">Log in</Link><Link href="/register" className="btn-primary">Join</Link></div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10">
        <h1 className="text-3xl font-semibold text-ink">Community Projects</h1>
        <p className="text-muted mt-2">Discover what Rising Innovators are building.</p>
        <div className="mt-8 grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {projects.map(p => (
            <div key={p.id} className="card-pad">
              <div className="flex items-center gap-2 mb-2">
                <span className="badge-green">{p.visibility}</span>
                {p.category && <span className="badge-gray">{p.category}</span>}
              </div>
              <h2 className="font-semibold text-ink">{p.name}</h2>
              <p className="text-sm text-muted mt-2 line-clamp-3">{p.description || "No description"}</p>
              {p.tech_stack && <p className="text-xs text-muted mt-3">{p.tech_stack}</p>}
              {p.github_repo_url && <a href={p.github_repo_url} target="_blank" className="text-sm text-primary hover:underline mt-3 inline-block">View repository</a>}
            </div>
          ))}
          {projects.length === 0 && <div className="text-muted">No public projects yet.</div>}
        </div>
      </main>
    </div>
  );
}
