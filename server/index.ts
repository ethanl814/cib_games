import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// Built: dist/server.mjs next to dist/client. Dev (tsx): server/index.ts, client built into ../dist/client.
const clientDir = [path.join(here, 'client'), path.join(here, '..', 'dist', 'client')].find((d) => existsSync(path.join(d, 'index.html'))) ?? null;

const production = process.env.NODE_ENV === 'production';
let hostKey = process.env.HOST_KEY ?? '';
if (!hostKey) {
  hostKey = production ? randomBytes(6).toString('hex') : 'dev';
  console.log(`[cib] HOST_KEY not set; using "${hostKey}" for this run.`);
}

const server = await startServer({
  port: Number(process.env.PORT) || 3000,
  hostKey,
  dataDir: process.env.DATA_DIR ?? path.resolve('data'),
  clientDir,
});
console.log(`[cib] listening on ${server.url}${clientDir ? '' : ' (no built client found)'}`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    console.log(`[cib] ${sig}: saving and shutting down`);
    try {
      server.saveNow();
    } catch (e) {
      console.error(e);
    }
    process.exit(0);
  });
}
