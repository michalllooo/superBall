import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOriginAllowed } from './security';
import { WsHub } from './WsHub';

const ROOT = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught exception (process kept alive):', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled rejection (process kept alive):', reason);
});

const server = createServer((req, res) => {
  try {
    // Security & CORS headers (same-origin + optional ALLOWED_ORIGIN).
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Vary', 'Origin');

    const rawOrigin = req.headers.origin;
    if (rawOrigin) {
      const cleanOrigin = rawOrigin.trim().replace(/\/+$/, '');
      if (isOriginAllowed(cleanOrigin, req.headers.host)) {
        res.setHeader('Access-Control-Allow-Origin', cleanOrigin);
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      } else if ((process.env.ALLOWED_ORIGIN ?? '').trim().length > 0) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden origin');
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const rawPath = (req.url ?? '/').split('?')[0];
    let decodedPath = '/';
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    // 1) Health check endpoint for Render / load balancers.
    if (decodedPath === '/health') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(JSON.stringify({ status: 'ok', uptime: Math.round(process.uptime()) }));
      return;
    }

    // 2) Never return SPA index.html for WebSocket or API paths.
    if (decodedPath === '/ws' || decodedPath.startsWith('/ws/')) {
      res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Upgrade Required');
      return;
    }
    if (decodedPath === '/api' || decodedPath.startsWith('/api/')) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Not Found' }));
      return;
    }

    if (!existsSync(ROOT)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('SuperBall server running (/ws, /health). Run `npm run build` to serve static client.');
      return;
    }

    // 3) Strict canonical path traversal check against `dist`.
    const candidate = resolve(ROOT, `.${decodedPath.startsWith('/') ? decodedPath : `/${decodedPath}`}`);
    if (candidate !== ROOT && !candidate.startsWith(`${ROOT}${sep}`)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    // 4) Serve static file if it exists; otherwise SPA fallback to `index.html` for routes (e.g. /room/ABC123).
    let filePath = candidate;
    const requestedExt = extname(decodedPath).toLowerCase();
    const isExistingFile = existsSync(filePath) && statSync(filePath).isFile();

    if (!isExistingFile) {
      if (requestedExt && requestedExt !== '.html') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      filePath = resolve(ROOT, 'index.html');
      if (!existsSync(filePath)) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Frontend build index.html missing');
        return;
      }
    }

    const ext = extname(filePath).toLowerCase();
    const isImmutableAsset = decodedPath.startsWith('/assets/') && ext !== '.html';
    res.writeHead(200, {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(readFileSync(filePath));
  } catch (err) {
    console.error('[Server] HTTP request error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  }
});

const hub = new WsHub();
hub.attach(server, '/ws');

server.listen(PORT, HOST, () => {
  const allowed = (process.env.ALLOWED_ORIGIN ?? '').trim() || 'same-origin + local dev';
  console.log(`SuperBall server listening on http://${HOST}:${PORT} (WS: /ws, Health: /health, CORS: ${allowed})`);
});

const shutdown = () => {
  hub.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
