import Link from "next/link";
import { DashboardShell } from "@/components/layout/DashboardShell";

export default function CommunityPage() {
  return (
    <DashboardShell title="Community">
      <div className="grid md:grid-cols-2 gap-6">
        <div className="card-pad">
          <h2 className="font-semibold text-ink">Questions & Answers</h2>
          <p className="text-sm text-muted mt-2">Ask technical questions, share answers, and learn together.</p>
          <Link href="/dashboard/questions" className="btn-primary mt-4 inline-flex">Go to Questions</Link>
        </div>
        <div className="card-pad">
          <h2 className="font-semibold text-ink">Projects</h2>
          <p className="text-sm text-muted mt-2">Discover what the community is building and collaborate.</p>
          <Link href="/dashboard/projects" className="btn-secondary mt-4 inline-flex">Explore Projects</Link>
        </div>
      </div>
    </DashboardShell>
  );
}
