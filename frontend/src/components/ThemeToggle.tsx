"use client";
import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";

/**
 * Direct light/dark theme toggle — one click flips the theme instantly.
 * No dropdown or menu. The chosen theme is persisted by ThemeContext.
 */
export function ThemeToggle() {
  const { resolved, setMode } = useTheme();
  const dark = resolved === "dark";
  // Bumping the key re-mounts the icon so its swap animation replays.
  const [spin, setSpin] = useState(0);

  const flip = () => {
    setMode(dark ? "light" : "dark");
    setSpin((s) => s + 1);
  };

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={flip}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
    >
      <span key={spin} className="theme-toggle__icon" aria-hidden="true">
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </span>
    </button>
  );
}
