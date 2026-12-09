/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: { sans: ['"Inter Variable"', "Segoe UI", "system-ui", "sans-serif"], mono: ['"Cascadia Mono"', "Consolas", "ui-monospace", "monospace"] },
      colors: {
        brand: { 50: "#eef6fc", 100: "#d7eaf7", 200: "#b0d5ef", 300: "#7ab8e2", 400: "#3f95cf", 500: "#1676b5", 600: "#015486", 700: "#03446d", 800: "#06375a", 900: "#082c49", 950: "#051a2d" },
        accent: { 300: "#ffdf6b", 400: "#fdd033", 500: "#fcc103", 600: "#d9a400" },
        ink: { 50: "#f5f7fa", 100: "#eceff4", 200: "#dfe4eb", 300: "#c5cdd8", 400: "#94a0b2", 500: "#66748a", 600: "#4b586c", 700: "#344052", 800: "#1e2836", 850: "#152030", 900: "#0f1824", 950: "#0a111b" },
      },
      boxShadow: {
        card: "0 1px 2px rgba(15,24,36,.04), 0 2px 8px rgba(15,24,36,.04)",
        lift: "0 10px 30px -10px rgba(1,84,134,.25)",
        glow: "0 0 0 1px rgba(252,193,3,.25), 0 8px 30px -6px rgba(252,193,3,.35)",
      },
      borderRadius: { xl: "0.875rem", "2xl": "1.125rem" },
      keyframes: {
        mesh: { "0%,100%": { transform: "translate(0,0) scale(1)" }, "50%": { transform: "translate(4%,-3%) scale(1.08)" } },
        pulseDot: { "0%,100%": { opacity: 1 }, "50%": { opacity: .35 } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
      },
      animation: { mesh: "mesh 18s ease-in-out infinite", pulseDot: "pulseDot 1.6s ease-in-out infinite", shimmer: "shimmer 1.6s infinite" },
    },
  },
  plugins: [],
};
