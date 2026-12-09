import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Compilé dans backend/web : le serveur Python sert l'interface (aucun accès Internet nécessaire).
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  build: { outDir: "../backend/web", emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { port: 5173, proxy: { "/api": "http://localhost:8080" } },
});
