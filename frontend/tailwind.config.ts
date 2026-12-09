import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // Brand palette — Innovation Green (primary), Deep Forest Green (forest),
        // Emerald accent, charcoal/white neutrals (ink/surface/bg CSS variables).
        primary: {
          DEFAULT: "#108A00", // Innovation Green (AA: 4.51:1 vs white)
          dark: "#0B6E00",
          light: "#E8F7E6",
        },
        accent: "#10B981", // Emerald accent
        forest: {
          950: "#03170b",
          900: "#062b16",
          800: "#0a3d1e",
          700: "#0d5227",
        },
        charcoal: "#181818",
        ink: "var(--ink)",
        muted: "var(--muted)",
        surface: "var(--surface)",
        bg: "var(--bg)",
        border: "var(--border)",
        danger: "#DC2626",
        warning: "#F59E0B",
        success: "#16A34A",
      },
      fontFamily: {
        // Primary application font (next/font/google, see src/app/layout.tsx).
        sans: ["var(--font-jakarta)", "Plus Jakarta Sans", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"],
        display: ["var(--font-jakarta)", "Plus Jakarta Sans", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"],
        // Dense UI (tables, forms, labels, dashboards): Inter.
        ui: ["var(--font-inter)", "Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(0,0,0,0.04), 0 4px 12px rgba(0,0,0,0.03)",
        auth: "0 24px 60px -12px rgba(2, 24, 10, 0.45), 0 8px 24px rgba(2, 24, 10, 0.25)",
      },
    },
  },
  plugins: [],
};
export default config;
