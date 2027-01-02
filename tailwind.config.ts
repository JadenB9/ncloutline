import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

// every colour reads a CSS variable from globals.css, where the dark and the
// light values live side by side. the variables hold bare rgb channels
// ("14 15 20") so tailwind's opacity modifiers (bg-bg-elevated/60) still work.
function v(name: string) {
  return `rgb(var(${name}) / <alpha-value>)`;
}

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: {
          base: v("--bg-base"),
          deep: v("--bg-deep"),
          panel: v("--bg-panel"),
          elevated: v("--bg-elevated"),
        },
        border: {
          DEFAULT: v("--border"),
          strong: v("--border-strong"),
        },
        text: {
          primary: v("--text-primary"),
          secondary: v("--text-secondary"),
          dim: v("--text-dim"),
        },
        accent: {
          cyan: v("--accent"),
          green: v("--green"),
          amber: v("--amber"),
          red: v("--red"),
        },
        fill: {
          DEFAULT: v("--fill"),
          hover: v("--fill-hover"),
          active: v("--fill-active"),
          ink: v("--on-fill"),
          green: v("--fill-green"),
          "green-hover": v("--fill-green-hover"),
          "green-active": v("--fill-green-active"),
        },
        diff: {
          easy: v("--green"),
          medium: v("--amber"),
          hard: v("--red"),
        },
      },
      fontFamily: {
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-sans)", "sans-serif"],
      },
      borderRadius: {
        none: "0",
        sm: "6px",
        DEFAULT: "8px",
        md: "10px",
        lg: "12px",
        xl: "16px",
      },
      boxShadow: {
        hard: "var(--shadow-hard)",
        soft: "var(--shadow-soft)",
        glow: "0 0 0 3px rgb(var(--accent) / 0.18)",
        "glow-green": "0 0 0 3px rgb(var(--green) / 0.18)",
      },
      keyframes: {
        "cursor-blink": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0" },
        },
        "slide-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "rise-in": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        blink: "cursor-blink 1s step-end infinite",
        "slide-in": "slide-in 120ms ease-out",
        "rise-in": "rise-in 500ms cubic-bezier(0.16, 1, 0.3, 1) both",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
    // `light:` applies while <html data-theme="light"> is set, which is how
    // the rest of j4den.com marks light mode. dark is the default and
    // carries no attribute.
    plugin(({ addVariant }) => {
      addVariant("touch", "@media (pointer: coarse)");
      addVariant("light", ':root[data-theme="light"] &');
    }),
  ],
};

export default config;
