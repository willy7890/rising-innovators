"use client";
import { useState } from "react";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { apiFetch } from "@/lib/api";

export default function SettingsPage() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      await apiFetch("/auth/change-password", { method: "POST", body: JSON.stringify({ current_password: current, new_password: next }) });
      setMsg({ type: "ok", text: "Password changed." });
      setCurrent(""); setNext("");
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
  };
  return (
    <DashboardShell title="Settings">
      <div className="max-w-xl card-pad">
        <h2 className="font-semibold text-ink mb-4">Change password</h2>
        {msg && <div className={`mb-4 p-3 rounded-lg text-sm border ${msg.type === "ok" ? "bg-green-50 text-green-700 border-green-100" : "bg-red-50 text-red-700 border-red-100"}`}>{msg.text}</div>}
        <form onSubmit={submit} className="space-y-4">
          <div><label className="label">Current password</label><input className="input" type="password" value={current} onChange={e => setCurrent(e.target.value)} required /></div>
          <div><label className="label">New password</label><input className="input" type="password" value={next} onChange={e => setNext(e.target.value)} required minLength={8} /></div>
          <button className="btn-primary" type="submit">Update password</button>
        </form>
      </div>
    </DashboardShell>
  );
}
