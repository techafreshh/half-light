import { defineConfig } from 'vite';

export default defineConfig({
  // The shipped artifact is a plain static folder served from any host.
  build: {
    outDir: 'dist',
    // Three.js is a single ~530 kB chunk in this skeleton (~131 kB gzip).
    chunkSizeWarningLimit: 600,
  },
  // Bind all interfaces so probes and the sandbox port proxy reach the server
  // through either 127.0.0.1 or localhost (which can resolve to ::1).
  server: {
    host: true,
  },
  preview: {
    host: true,
    port: 4173,
  },
});
