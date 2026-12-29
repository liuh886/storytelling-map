import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startStaticServer } from '../src/engine/serve.mjs';

function rawGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

test('static server serves webp MIME, directories, range and blocks sibling path escape', async t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-serve-'));
  const root = path.join(parent, 'root');
  const sibling = path.join(parent, 'root-secret');
  fs.mkdirSync(root);
  fs.mkdirSync(sibling);
  fs.writeFileSync(path.join(root, 'index.html'), '<h1>ok</h1>');
  fs.writeFileSync(path.join(root, 'tile.webp'), Buffer.from([1, 2, 3, 4, 5]));
  fs.writeFileSync(path.join(sibling, 'secret.txt'), 'secret');
  const server = await startStaticServer(root);
  t.after(async () => {
    await server.close();
    fs.rmSync(parent, { recursive: true, force: true });
  });
  const index = await rawGet(`${server.url}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers['content-type'], /text\/html/);
  const webp = await rawGet(`${server.url}/tile.webp`);
  assert.equal(webp.status, 200);
  assert.equal(webp.headers['content-type'], 'image/webp');
  assert.deepEqual([...webp.body], [1, 2, 3, 4, 5]);
  const ranged = await new Promise((resolve, reject) => {
    http.get(`${server.url}/tile.webp`, { headers: { range: 'bytes=1-3' } }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
  assert.equal(ranged.status, 206);
  assert.deepEqual([...ranged.body], [2, 3, 4]);
  assert.equal(ranged.headers['content-range'], 'bytes 1-3/5');
  const escape = await rawGet(`${server.url}/..%2froot-secret%2fsecret.txt`);
  assert.equal(escape.status, 403);
  assert.ok(!escape.body.toString().includes('secret'));
});

test('static server sets immutable cache-control only for 16-hex hashed assets', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-serve-cache-'));
  fs.mkdirSync(path.join(root, 'assets'));
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'index.html'), '<h1>ok</h1>');
  fs.writeFileSync(path.join(root, 'data/map.json'), '{}');
  fs.writeFileSync(path.join(root, 'assets/engine.js'), 'export {};');
  fs.writeFileSync(path.join(root, 'assets/engine.0123456789abcdef.js'), 'export {};');
  fs.writeFileSync(path.join(root, 'assets/engine.0123456789abcdef.css'), 'body{}');
  fs.writeFileSync(path.join(root, 'assets/worker.0123456789abcdef.mjs'), 'export {};');
  fs.writeFileSync(path.join(root, 'data/layer.0123456789abcdef.json'), '{}');
  fs.writeFileSync(path.join(root, 'data/bathymetry.0123456789abcdef.webp'), Buffer.from([1, 2, 3, 4]));
  fs.writeFileSync(path.join(root, 'data/bathymetry.0123456789abcdef.equal-area.webp'), Buffer.from([1, 2, 3, 4]));
  fs.writeFileSync(path.join(root, 'data/bathymetry.0123456789abcdef.equirectangular.webp'), Buffer.from([1, 2, 3, 4]));
  const server = await startStaticServer(root);
  t.after(async () => {
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const hashed of [
    '/assets/engine.0123456789abcdef.js',
    '/assets/engine.0123456789abcdef.css',
    '/assets/worker.0123456789abcdef.mjs',
    '/data/layer.0123456789abcdef.json',
    '/data/bathymetry.0123456789abcdef.webp',
    '/data/bathymetry.0123456789abcdef.equal-area.webp',
    '/data/bathymetry.0123456789abcdef.equirectangular.webp',
  ]) {
    const res = await rawGet(`${server.url}${hashed}`);
    assert.equal(res.status, 200, hashed);
    assert.equal(res.headers['cache-control'], 'public, max-age=31536000, immutable', hashed);
    assert.equal(res.headers['x-content-type-options'], 'nosniff', hashed);
  }
  const badUri = await rawGet(`${server.url}/%E0%A4%A`);
  assert.equal(badUri.status, 400);
  const badMethod = await new Promise((resolve, reject) => {
    const req = http.request(`${server.url}/index.html`, { method: 'POST' }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(badMethod.status, 405);
  const rangedHashed = await new Promise((resolve, reject) => {
    http.get(`${server.url}/data/bathymetry.0123456789abcdef.webp`, { headers: { range: 'bytes=0-1' } }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    }).on('error', reject);
  });
  assert.equal(rangedHashed.status, 206);
  assert.equal(rangedHashed.headers['cache-control'], 'public, max-age=31536000, immutable');
  for (const unhashed of ['/index.html', '/data/map.json', '/assets/engine.js']) {
    const res = await rawGet(`${server.url}${unhashed}`);
    assert.equal(res.status, 200, unhashed);
    assert.equal(res.headers['cache-control'], 'no-store', unhashed);
  }
});
