import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seedDemo } from './seed.mjs';
import { createTrpc } from './trpc.mjs';

const root = process.env.LILKA_DEMO_ROOT ?? '/tmp/lilka-demo';
const serverUrl = process.env.LILKA_DEMO_SERVER_URL ?? 'http://127.0.0.1:3100';

const ids = await seedDemo({
  trpc: createTrpc(serverUrl),
  root,
  log: (line) => process.stdout.write(`[seed] ${line}\n`),
});
writeFileSync(join(root, 'demo-ids.json'), `${JSON.stringify(ids, null, 2)}\n`);
process.stdout.write(`[seed] wrote ${join(root, 'demo-ids.json')}\n`);
