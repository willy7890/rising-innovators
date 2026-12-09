import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function EmptyState({ icon: Icon, title, description, action, className = "" }: {
  icon: LucideIcon; title: string; description?: string; action?: ReactNode; className?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center px-6 py-12 ${className}`}>
      <div className="w-14 h-14 rounded-2xl bg-primary-light dark:bg-primary/15 text-primary flex items-center justify-center mb-4">
        <Icon size={26} />
      </div>
      <h3 className="font-semibold text-ink">{title}</h3>
      {description && <p className="text-sm text-muted mt-1.5 max-w-md">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function CardSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`card p-5 animate-pulse ${className}`} aria-hidden="true">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-black/10 dark:bg-white/10 shrink-0" />
        <div className="flex-1 space-y-2">
          <div className="h-3.5 w-2/3 bg-black/10 dark:bg-white/10 rounded" />
          <div className="h-3 w-1/2 bg-black/5 dark:bg-white/5 rounded" />
        </div>
      </div>
      <div className="h-3 w-full bg-black/5 dark:bg-white/5 rounded mt-4" />
      <div className="h-3 w-3/4 bg-black/5 dark:bg-white/5 rounded mt-2" />
    </div>
  );
}

export function RowSkeleton() {
  return (
    <div className="p-5 flex items-center gap-3 animate-pulse" aria-hidden="true">
      <div className="w-10 h-10 rounded-full bg-black/10 dark:bg-white/10 shrink-0" />
      <div className="flex-1 space-y-2">
        <div className="h-3.5 w-1/3 bg-black/10 dark:bg-white/10 rounded" />
        <div className="h-3 w-1/2 bg-black/5 dark:bg-white/5 rounded" />
      </div>
    </div>
  );
}
