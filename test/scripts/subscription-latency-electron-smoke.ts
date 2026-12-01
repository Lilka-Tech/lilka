import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initTRPC } from '@trpc/server';
import { attachLocalSubscriptions } from '../../src/server/shared/helpers/http/local-subscriptions';

const temporary = mkdtempSync(path.join(tmpdir(), 'lilka-subscription-latency-'));
const output = path.resolve('output/playwright/subscription-latency-electron/proof.json');
mkdirSync(path.dirname(output), { recursive: true });
const build = await Bun.build({ entrypoints: ['test/scripts/fixtures/subscription-latency-electron/renderer.ts'], target: 'browser' });
if (!build.success) throw new Error('Renderer fixture failed to bundle');
const renderer = await build.outputs[0]!.text();
const t = initTRPC.create();
let active = 0;
const router = t.router({
  events: t.procedure.subscription(async function* ({ signal }) {
    active++;
    try {
      yield 'ready';
      await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve(), { once: true }));
    } finally {
      active--;
    }
  }),
});
const server = createServer((req, res) => {
  if (req.url?.startsWith('/events')) {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ready\n\n');
  } else if (req.url === '/ping') res.end('ready');
  else if (req.url === '/active') res.end(String(active));
  else if (req.url === '/fixture.js') {
    res.setHeader('content-type', 'application/javascript');
    res.end(renderer);
  } else res.end('<html><script type="module" src="/fixture.js"></script></html>');
});
const subscriptions = attachLocalSubscriptions(server, router, () => ({}));
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const env = {
  ...process.env,
  SUBSCRIPTION_QA_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
  SUBSCRIPTION_QA_USER_DATA: temporary,
  SUBSCRIPTION_QA_OUTPUT: output,
};
delete env.ELECTRON_RUN_AS_NODE;
try {
  const qa = Bun.spawn(['node_modules/.bin/electron', 'test/scripts/fixtures/subscription-latency-electron/electron-main.cjs'], {
    env,
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const code = await qa.exited;
  if (code !== 0) throw new Error(`Electron latency smoke failed: ${code}`);
} finally {
  await subscriptions.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(temporary, { recursive: true, force: true });
}
