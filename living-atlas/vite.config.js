import fs from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const root = fileURLToPath(new URL('.', import.meta.url));

/*
 * The Vite entry is app.html so the source directory keeps a clear separation
 * between the editable entry and the generated page. The build renames
 * app.html -> index.html in dist (for QA), then publishes a copy to
 * living-atlas/index.html so the repository root portal can link directly to
 * `living-atlas/` with a plain static server (no build step needed to browse).
 */
function renameEntryToIndex() {
  return {
    name: 'rename-entry-to-index',
    closeBundle() {
      const dist = resolve(root, 'dist');
      const from = resolve(dist, 'app.html');
      const to = resolve(dist, 'index.html');
      if (fs.existsSync(from)) fs.renameSync(from, to);
      if (fs.existsSync(to)) fs.copyFileSync(to, resolve(root, 'index.html'));
    },
  };
}

/*
 * In dev, `living-atlas/index.html` is the committed build artifact. Rewrite
 * `/` to the editable app.html so `npm run dev` and `qa/shoot.mjs --dev` always
 * exercise live source rather than a stale copy.
 */
function devRootToApp() {
  return {
    name: 'dev-root-to-app',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html') req.url = '/app.html';
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [devRootToApp(), viteSingleFile(), renameEntryToIndex()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: false,
    assetsInlineLimit: 8 * 1024 * 1024,
    rollupOptions: {
      input: resolve(root, 'app.html'),
    },
  },
});
