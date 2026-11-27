// Zero-dependency static server for local viewing.  Usage:  node serve.mjs [port]
import http from 'node:http';
import { createReadStream, statSync, readFileSync } from 'node:fs';
import { join, extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

export function startServer(port = 5173) {
  const server = http.createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/') path = '/index.html';
    if (path === '/favicon.ico') { res.writeHead(204).end(); return; }
    const file = normalize(join(root, path));
    if (!file.startsWith(root + sep)) { res.writeHead(403).end('Forbidden'); return; }
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
    } catch {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let port = Number(process.argv[2]) || 5173;
  for (let tries = 0; tries < 20; tries++, port++) {
    try {
      await startServer(port);
      console.log(`\n  Pelican on a Pelican  →  http://localhost:${port}\n`);
      break;
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
    }
  }
}
