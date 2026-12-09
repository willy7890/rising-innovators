import { DashboardShell } from "@/components/layout/DashboardShell";
import Link from "next/link";

export default function RepositoriesPage() {
  return (
    <DashboardShell title="Repositories">
      <div className="card-pad">
        <h2 className="font-semibold text-ink">Project repositories</h2>
        <p className="text-sm text-muted mt-2">Repositories are linked to projects. Open a project to view or add GitHub/external repository links. Native Git hosting can be added as a secure separate phase.</p>
        <Link href="/dashboard/projects" className="btn-primary mt-4 inline-flex">Go to Projects</Link>
      </div>
    </DashboardShell>
  );
}
