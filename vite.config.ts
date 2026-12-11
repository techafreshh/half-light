import { defineConfig } from 'vite';

// Hosts and verification harnesses reserve a port and export it as PORT; fall
// back to Vite's preview default when the variable is absent or unusable.
const envPort = Number.parseInt(process.env.PORT ?? '', 10);
const port = Number.isInteger(envPort) && envPort > 0 ? envPort : 4173;

export default defineConfig({
  // The shipped artifact is a plain static folder served from any host.
  build: {
    outDir: 'dist',
    // Three.js plus its postprocessing addons ship as one ~650 kB chunk
    // (~165 kB gzip); the jam artifact is a single static bundle by design.
    chunkSizeWarningLimit: 700,
  },
  // Bind all interfaces so probes and the sandbox port proxy reach the server
  // through either 127.0.0.1 or localhost (which can resolve to ::1).
  server: {
    host: true,
    port,
  },
  preview: {
    host: true,
    port,
  },
});
