"use client";
import { useEffect, useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<any[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const load = () => apiFetch<any[]>("/admin/settings").then(setSettings).catch((e) => setMsg({ type: "err", text: e.message }));
  useEffect(() => { load(); }, []);

  const save = async (key: string, value: string) => {
    setMsg(null);
    try {
      await apiFetch(`/admin/settings/${encodeURIComponent(key)}?value=${encodeURIComponent(value)}`, { method: "PUT" });
      setMsg({ type: "ok", text: "Setting updated." });
      load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };

  return (
    <DashboardShell title="System Settings">
      <div className="space-y-4">
        {msg && <div className={`p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}
        <div className="card">
          <div className="divide-y divide-border">
            {settings.map((s) => (
              <div key={s.key} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-ink">{s.key}</p>
                  <p className="text-sm text-muted">{s.description || "No description"}</p>
                </div>
                <div className="flex gap-2">
                  <input className="input w-48" defaultValue={s.value} id={`setting-${s.key}`} />
                  <button className="btn-secondary" onClick={() => {
                    const el = document.getElementById(`setting-${s.key}`) as HTMLInputElement;
                    save(s.key, el.value);
                  }}>Save</button>
                </div>
              </div>
            ))}
            {settings.length === 0 && <div className="p-6 text-sm text-muted">No settings found.</div>}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
