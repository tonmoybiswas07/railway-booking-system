import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#0F1E36",
          900: "#1A2E4A",
          700: "#2A3F5E",
        },
        ivory: {
          50: "#FAF7F2",
          100: "#F3EFE9",
        },
        coral: {
          500: "#E85D4A",
          600: "#C94A3A",
        },
      },
      fontFamily: {
        display: ["Georgia", "serif"],
        body: ["system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
