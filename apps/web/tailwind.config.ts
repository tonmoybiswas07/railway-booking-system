import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#0B172A",
          900: "#142642",
          800: "#1E3456",
          700: "#2E466B",
          500: "#5A7194",
        },
        ivory: {
          50: "#FAF7F2",
          100: "#F3EFE9",
          200: "#EAE3D8",
        },
        coral: {
          50: "#FFF4F2",
          100: "#FDE5E0",
          200: "#F9C7BE",
          500: "#E85D4A",
          600: "#C94A3A",
        },
        brass: {
          400: "#DFB864",
          500: "#C89B3C",
          600: "#A67C28",
        },
      },
      fontFamily: {
        display: ["Georgia", "Cambria", "Times New Roman", "serif"],
        body: ["system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(11, 23, 42, 0.04), 0 8px 24px -12px rgba(11, 23, 42, 0.08)",
        elevated: "0 12px 36px -14px rgba(11, 23, 42, 0.16), 0 2px 6px rgba(11, 23, 42, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
