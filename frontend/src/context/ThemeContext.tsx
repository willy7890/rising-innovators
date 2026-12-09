"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark" | "system";
type Ctx = { mode: ThemeMode; resolved: "light" | "dark"; setMode: (m: ThemeMode) => void };
const ThemeCtx = createContext<Ctx>({ mode: "light", resolved: "light", setMode: () => {} });
export const useTheme = () => useContext(ThemeCtx);

function systemDark() { return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches; }

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("light");
  const [resolved, setResolved] = useState<"light" | "dark">("light");

  useEffect(() => {
    const saved = (localStorage.getItem("theme") as ThemeMode | null) || "light";
    setModeState(saved === "dark" || saved === "system" ? saved : "light");
  }, []);

  useEffect(() => {
    const apply = () => {
      const dark = mode === "dark" || (mode === "system" && systemDark());
      setResolved(dark ? "dark" : "light");
      document.documentElement.classList.toggle("dark", dark);
    };
    apply();
    if (mode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [mode]);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    localStorage.setItem("theme", m);
  }, []);

  return <ThemeCtx.Provider value={{ mode, resolved, setMode }}>{children}</ThemeCtx.Provider>;
}
