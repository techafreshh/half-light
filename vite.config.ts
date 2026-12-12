import { defineConfig } from 'vite';

// Hosts and verification harnesses reserve a port and export it as PORT; fall
// back to Vite's preview default when the variable is absent or unusable.
const envPort = Number.parseInt(process.env.PORT ?? '', 10);
const port = Number.isInteger(envPort) && envPort > 0 ? envPort : 4173;

/** Keep the public health probe a plain-text 200 in dev and preview. */
function healthProbe() {
  const middleware = (
    request: { url?: string },
    response: { setHeader(name: string, value: string): void },
    next: () => void,
  ): void => {
    if (request.url?.split('?', 1)[0] === '/health') {
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
    }
    next();
  };
  return {
    name: 'half-light-health-probe',
    configureServer(server: { middlewares: { use(fn: typeof middleware): void } }) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server: {
      middlewares: { use(fn: typeof middleware): void };
    }) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [healthProbe()],
  // Jam hosts serve the extracted zip from a sub-path, not the domain root,
  // so asset URLs must be relative to index.html. The game has no client
  // routing, so relative resolution against the entry page is always safe.
  base: './',
  // The shipped artifact is a plain static folder served from any host.
  build: {
    outDir: 'dist',
    // Three.js plus its postprocessing addons ship as one ~735 kB chunk
    // (~190 kB gzip); the jam artifact is a single static bundle by design.
    chunkSizeWarningLimit: 800,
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
