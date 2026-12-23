import fs from 'node:fs/promises';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/** Отдаёт файлы из publicDir; неизвестные пути — index.html (SPA). Защита от path traversal. */
export async function serveStatic(req, res, pathname, publicDir) {
  const decoded = decodeURIComponent(pathname);
  let filePath = path.normalize(path.join(publicDir, decoded));
  if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  let stat = await fs.stat(filePath).catch(() => null);
  if (!stat || stat.isDirectory()) {
    filePath = path.join(publicDir, 'index.html');
    stat = await fs.stat(filePath).catch(() => null);
    if (!stat) {
      res.writeHead(404).end('Not found');
      return;
    }
  }
  const ext = path.extname(filePath).toLowerCase();
  // Файлы без хеша в имени: браузер кэширует, но перепроверяет при каждом запросе (304, если не менялись).
  const lastModified = new Date(Math.floor(stat.mtimeMs / 1000) * 1000).toUTCString();
  const headers = { 'Cache-Control': 'no-cache', 'Last-Modified': lastModified };
  const since = Date.parse(req.headers['if-modified-since'] ?? '');
  if (!Number.isNaN(since) && since >= Date.parse(lastModified)) {
    res.writeHead(304, headers).end();
    return;
  }
  const body = await fs.readFile(filePath);
  res.writeHead(200, {
    ...headers,
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Content-Length': body.length,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}
