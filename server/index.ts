import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOriginAllowed } from './security';
import { WsHub } from './WsHub';

const ROOT = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const PORT = Number(process.env.PORT ?? 3001);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught exception (process kept alive):', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled rejection (process kept alive):', reason);
});

const server = createServer((req, res) => {
  try {
    // Security & CORS headers (configured via ALLOWED_ORIGIN in production).
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Vary', 'Origin');

    const origin = req.headers.origin;
    if (origin) {
      if (isOriginAllowed(origin, req.headers.host)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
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

    if (!existsSync(ROOT)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('SuperBall WebSocket server running (/ws). Run `npm run build` to serve static client here.');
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

    // Strict canonical path traversal check.
    const candidate = resolve(ROOT, `.${decodedPath.startsWith('/') ? decodedPath : `/${decodedPath}`}`);
    if (candidate !== ROOT && !candidate.startsWith(`${ROOT}${sep}`)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    let filePath = candidate;
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = resolve(ROOT, 'index.html');
    }

    const ext = extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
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

server.listen(PORT, () => {
  const allowed = (process.env.ALLOWED_ORIGIN ?? '').trim() || 'localhost / LAN (dev default)';
  console.log(`SuperBall server listening on http://localhost:${PORT} (WebSocket: /ws, ALLOWED_ORIGIN: ${allowed})`);
});
