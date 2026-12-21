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
