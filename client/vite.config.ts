import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Im Entwicklungsmodus leitet Vite API, Karten und WebSocket an den Go-Server weiter.
const backend = process.env.RISILANKO_BACKEND ?? 'http://localhost:8080';

export default defineConfig({
  server: {
    proxy: {
      '/api': backend,
      '/maps': backend,
      '/music': backend,
      '/ws': { target: backend, ws: true },
    },
  },
  build: {
    outDir: 'dist',
    // Three.js für die Kampfansicht macht das Hauptpaket gut 500 kB groß; im LAN kein Problem.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
      },
    },
  },
});
