import { readFile } from 'node:fs/promises';
import { HookTraceOutbox } from '@/server/lilka/messages/outbound/adapters/hook-trace-outbox';

const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
const outbox = new HookTraceOutbox({ options: { database: input.database } } as any);
await outbox.enqueue(input.boundary, input.runtime);
await outbox.enqueue({ ...input.boundary, boundary: 'run', phase: 'after' });
console.log('DURABLE');
setInterval(() => {}, 1000);
