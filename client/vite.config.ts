import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Versionsnummer für den Info-Dialog, gepflegt in package.json. Der Release-Build
// reicht die Version aus dem Git-Tag über RISILANKO_VERSION herein.
const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string };
const appVersion = process.env.RISILANKO_VERSION || pkg.version;

// Im Entwicklungsmodus leitet Vite API, Karten und WebSocket an den Go-Server weiter.
const backend = process.env.RISILANKO_BACKEND ?? 'http://localhost:8080';

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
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
        editor: resolve(import.meta.dirname, 'editor.html'),
      },
    },
  },
});
