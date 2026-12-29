import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const IMMUTABLE_ASSET_RE = /\.[a-f0-9]{16}(?:\.(?:equirectangular|equal-area))?\.(js|mjs|css|webp|png|json|woff2)$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.pmtiles': 'application/octet-stream',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.pbf': 'application/x-protobuf',
};

// Ports Chromium refuses to navigate to (ERR_UNSAFE_PORT); an ephemeral
// allocation can land on one of them (5060 was hit during release QA).
const CHROME_RESTRICTED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95,
  101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161,
  179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563,
  587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060,
  5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080,
]);

function listenEphemeral(server) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server.address().port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, '127.0.0.1');
  });
}

/**
 * Serve a built web directory on an ephemeral localhost port.
 * Supports HTTP Range requests so the PMTiles protocol works offline.
 */
export function startStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  const server = http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, {
          'content-type': 'text/plain; charset=utf-8',
          allow: 'GET, HEAD',
          'x-content-type-options': 'nosniff',
        });
        res.end('method not allowed');
        return;
      }
      const url = new URL(req.url, 'http://127.0.0.1');
      let urlPath;
      try {
        urlPath = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
        res.end('bad request');
        return;
      }
      if (urlPath.includes('\0')) {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
        res.end('bad request');
        return;
      }
      let filePath = path.resolve(root, `.${urlPath}`);
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        res.writeHead(403, { 'x-content-type-options': 'nosniff' });
        res.end('forbidden');
        return;
      }
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
        res.end('not found');
        return;
      }
      const stat = fs.statSync(filePath);
      const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      const cacheControl = IMMUTABLE_ASSET_RE.test(path.basename(filePath))
        ? 'public, max-age=31536000, immutable'
        : 'no-store';
      const range = req.headers.range;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match) {
          res.writeHead(416, { 'content-range': `bytes */${stat.size}`, 'x-content-type-options': 'nosniff' });
          res.end();
          return;
        }
        let start = match[1] === '' ? stat.size - Number(match[2]) : Number(match[1]);
        let end = match[2] === '' || match[1] === '' ? stat.size - 1 : Number(match[2]);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end >= stat.size || start > end) {
          res.writeHead(416, { 'content-range': `bytes */${stat.size}`, 'x-content-type-options': 'nosniff' });
          res.end();
          return;
        }
        res.writeHead(206, {
          'content-type': type,
          'content-length': end - start + 1,
          'content-range': `bytes ${start}-${end}/${stat.size}`,
          'accept-ranges': 'bytes',
          'cache-control': cacheControl,
          'x-content-type-options': 'nosniff',
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      res.writeHead(200, {
        'content-type': type,
        'content-length': stat.size,
        'accept-ranges': 'bytes',
        'cache-control': cacheControl,
        'x-content-type-options': 'nosniff',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
      res.end('internal server error');
    }
  });
  return (async () => {
    let port = 0;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      port = await listenEphemeral(server);
      if (!CHROME_RESTRICTED_PORTS.has(port)) break;
      await new Promise((done) => server.close(() => done()));
      port = 0;
    }
    if (!port || CHROME_RESTRICTED_PORTS.has(port)) {
      throw new Error('could not bind a Chrome-safe localhost port');
    }
    return {
      url: `http://127.0.0.1:${port}`,
      port,
      close: () => new Promise((done) => server.close(() => done())),
    };
  })();
}

export function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
