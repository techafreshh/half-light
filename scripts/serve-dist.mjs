/**
 * Serve the production build exactly as the jam host will: static files only,
 * plus the health probe the factory uses to decide the app booted.
 */
import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
};

function serveFile(request, response, filePath, status = 200) {
  const type =
    MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': filePath.includes(`${sep}assets${sep}`)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', () => response.destroy());
  stream.pipe(response);
}

function safePath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const relative = decoded.replace(/^\/+/, '');
  const destination = resolve(root, relative);
  if (destination !== root && !destination.startsWith(`${root}${sep}`)) {
    return null;
  }
  return destination;
}

export async function startStaticServer(options = {}) {
  const root = resolve(options.root ?? resolve(REPO_ROOT, 'dist'));
  const host = options.host ?? process.env.HOST ?? '0.0.0.0';
  const envPort = Number.parseInt(process.env.PORT ?? '', 10);
  const port =
    options.port ?? (Number.isInteger(envPort) && envPort > 0 ? envPort : 0);
  await access(resolve(root, 'index.html'));

  const server = createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end('Method Not Allowed');
      return;
    }

    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/health' || url.pathname === '/health/') {
      response.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': 2,
      });
      if (request.method === 'HEAD') response.end();
      else response.end('ok');
      return;
    }

    let filePath = safePath(root, url.pathname);
    if (!filePath) {
      response.writeHead(400);
      response.end('Bad Request');
      return;
    }
    if (url.pathname.endsWith('/')) filePath = resolve(filePath, 'index.html');

    try {
      const info = await stat(filePath);
      if (info.isFile()) {
        serveFile(request, response, filePath);
        return;
      }
    } catch {
      // Fall through to the SPA entry for client-side screen routes.
    }

    const hasExtension = extname(url.pathname) !== '';
    if (!hasExtension) {
      const index = resolve(root, 'index.html');
      try {
        await access(index);
        serveFile(request, response, index, 200);
        return;
      } catch {
        // The root check at startup already made this unlikely; report 404.
      }
    }

    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not Found');
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const address = server.address();
  const actualPort =
    typeof address === 'object' && address ? address.port : port;
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}/`;

  return {
    server,
    root,
    host,
    port: actualPort,
    url,
    close: () =>
      new Promise((resolveClose) => {
        server.closeAllConnections?.();
        server.close(() => resolveClose());
      }),
  };
}

async function main() {
  const portArgument = process.argv.findIndex(
    (argument) => argument === '--port' || argument === '-p',
  );
  const rootArgument = process.argv.findIndex(
    (argument) => argument === '--root' || argument === '-r',
  );
  const port =
    portArgument >= 0
      ? Number.parseInt(process.argv[portArgument + 1], 10)
      : undefined;
  const root =
    rootArgument >= 0 ? process.argv[rootArgument + 1] : undefined;
  if (Number.isFinite(port) && port === 0) {
    throw new Error('--port must be a positive port number');
  }

  const server = await startStaticServer({
    root: root ? resolve(root) : undefined,
    port: Number.isInteger(port) && port > 0 ? port : undefined,
  });
  console.log(`Half-Light jam build: ${server.url}`);
  console.log(`Health: ${server.url}health`);

  const shutdown = () => {
    void server.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

const invokedDirectly =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
