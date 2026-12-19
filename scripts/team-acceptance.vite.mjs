import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = path.join(repo, 'apps/web');
const req = createRequire(path.join(web, 'package.json'));
const imported = await import(pathToFileURL(req.resolve('@vitejs/plugin-vue')).href);
export default {
  root: web, envDir: repo, plugins: [imported.default()],
  resolve: { alias: { '@doccrm/shared': path.join(repo,'packages/shared/src/index.ts'), '@': path.join(web,'src') } },
  server: { host: '127.0.0.1', port: 5186, strictPort: true, fs: { allow: [repo] }, proxy: { '/api': { target: 'http://127.0.0.1:3106', changeOrigin: true } } },
};
