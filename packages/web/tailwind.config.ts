import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: "#16315E",
          dark:    "#0f2549",
          light:   "#1e3f75",
        },
        turquoise: {
          DEFAULT: "#10CFC9",
          dark:    "#0EA5A0",
          light:   "#5DE8E3",
        },

        // ── Semantic status colors ─────────────────────────────────
        status: {
          pending:    "#8B5CF6",  // purple  — PENDING_APPROVAL
          open:       "#64748B",  // slate   — OPEN
          progress:   "#10CFC9",  // turquoise — IN_PROGRESS
          hold:       "#F59E0B",  // amber   — ON_HOLD
          resolved:   "#10B981",  // emerald — RESOLVED
          closed:     "#16315E",  // navy    — CLOSED
          rejected:   "#EF4444",  // red     — REJECTED
        },

        // ── SLA traffic-light colors ───────────────────────────────
        sla: {
          ok:     "#10B981",  // green  — >50% time remaining
          near:   "#F59E0B",  // amber  — <25% time remaining
          breach: "#EF4444",  // red    — breached
        },

        // ── Priority colors ────────────────────────────────────────
        priority: {
          low:      "#94A3B8",  // slate-400
          medium:   "#3B82F6",  // blue-500
          high:     "#F97316",  // orange-500
          critical: "#EF4444",  // red-500
        },

        app:       "rgb(var(--color-bg) / <alpha-value>)",
        surface:   "rgb(var(--color-surface) / <alpha-value>)",
        main:      "rgb(var(--color-text-main) / <alpha-value>)",
        muted:     "rgb(var(--color-text-muted) / <alpha-value>)",
        "off-white": "rgb(var(--color-bg) / <alpha-value>)",
        border:    "rgb(var(--color-border) / <alpha-value>)",
      },

      fontFamily: {
        sans:    ["var(--font-lexend-deca)", "'Lexend Deca'", "-apple-system", "BlinkMacSystemFont", "'Segoe UI'", "Roboto", "'Helvetica Neue'", "Arial", "sans-serif"],
        display: ["var(--font-lexend-deca)", "'Lexend Deca'", "-apple-system", "BlinkMacSystemFont", "'Segoe UI'", "Roboto", "'Helvetica Neue'", "Arial", "sans-serif"],
        body:    ["var(--font-lexend-deca)", "'Lexend Deca'", "-apple-system", "BlinkMacSystemFont", "'Segoe UI'", "Roboto", "'Helvetica Neue'", "Arial", "sans-serif"],
        mono:    ["var(--font-jetbrains-mono)", "'JetBrains Mono'", "monospace"],
      },

      borderRadius: {
        card:  "8px",
        input: "6px",
        badge: "4px",
      },

      boxShadow: {
        card:         "0 1px 3px 0 rgba(22,49,94,0.06), 0 1px 2px -1px rgba(22,49,94,0.04)",
        "card-hover": "0 4px 12px 0 rgba(22,49,94,0.10), 0 2px 4px -1px rgba(22,49,94,0.06)",
        panel:        "0 8px 32px 0 rgba(22,49,94,0.10), 0 2px 8px 0 rgba(22,49,94,0.06)",
        "navy-sm":    "0 1px 4px 0 rgba(22,49,94,0.12)",
        "navy-md":    "0 4px 16px 0 rgba(22,49,94,0.12), 0 1px 4px 0 rgba(22,49,94,0.06)",
        "navy-lg":    "0 8px 32px 0 rgba(22,49,94,0.14), 0 2px 8px 0 rgba(22,49,94,0.08)",
      },

      keyframes: {
        "slide-up": {
          from: { opacity: "0", transform: "translateY(20px)" },
          to:   { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in-right": {
          from: { opacity: "0", transform: "translateX(16px)" },
          to:   { opacity: "1", transform: "translateX(0)" },
        },
        "blob-pulse": {
          "0%, 100%": { transform: "scale(1)",    opacity: "0.7" },
          "50%":      { transform: "scale(1.05)", opacity: "1"   },
        },
        "pulse-ring": {
          "0%":   { transform: "scale(1)",    opacity: "0.8" },
          "100%": { transform: "scale(1.4)",  opacity: "0"   },
        },
        "countdown-tick": {
          "0%, 100%": { opacity: "1" },
          "50%":      { opacity: "0.6" },
        },
      },

      animation: {
        "slide-up":       "slide-up 0.6s cubic-bezier(0.16, 1, 0.3, 1) both",
        "slide-in-right": "slide-in-right 0.3s cubic-bezier(0.16, 1, 0.3, 1) both",
        "blob-slow":      "blob-pulse 8s ease-in-out infinite",
        "blob-mid":       "blob-pulse 12s ease-in-out infinite alternate",
        "blob-fast":      "blob-pulse 10s ease-in-out infinite alternate-reverse",
        "pulse-ring":     "pulse-ring 1.2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "countdown":      "countdown-tick 1s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
