import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HookTraceOutbox } from '@/server/lilka/messages/outbound/adapters/hook-trace-outbox';

it('retains unreadable entries for retry while advancing to later valid deliveries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-outbox-io-'));
  try {
    const outbox = new HookTraceOutbox({ options: { database: join(directory, 'runtime.sqlite') } } as any);
    await outbox.enqueue({ projectId: 'qa-project', operationId: 'qa-operation', runId: 'qa-run', boundary: 'run', phase: 'after' } as any);
    // Real read() EISDIR failures: absence of readable content does not establish invalid JSON.
    await Promise.all(Array.from({ length: 500 }, (_, i) => mkdir(join(outbox.root!, `0-${String(i).padStart(10, '0')}-${randomUUID()}.json`))));
    expect((await outbox.deliveries()).every((delivery) => delivery.entry === null)).toBe(true);
    const nextBatch = await outbox.deliveries();
    expect(nextBatch).toHaveLength(1);
    expect(nextBatch[0].entry?.boundary.operationId).toBe('qa-operation');
    expect((await readdir(outbox.root!)).filter((name) => name.endsWith('.invalid'))).toHaveLength(0);
    expect(await readdir(outbox.root!)).toHaveLength(501);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('preserves 500 corrupt entries without starving a later valid delivery', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-outbox-poison-'));
  try {
    const outbox = new HookTraceOutbox({
      options: { database: join(directory, 'runtime.sqlite') },
    } as any);
    await outbox.enqueue({
      projectId: 'qa-project',
      operationId: 'qa-operation',
      runId: 'qa-run',
      boundary: 'run',
      phase: 'after',
    } as any);
    await Promise.all(
      Array.from({ length: 500 }, (_, i) =>
        writeFile(join(outbox.root!, `0-${String(i).padStart(10, '0')}-${randomUUID()}.json`), '{invalid', { mode: 0o600 }),
      ),
    );
    const firstBatch = await outbox.deliveries();
    expect(firstBatch).toHaveLength(500);
    expect(firstBatch.every((delivery) => delivery.entry === null)).toBe(true);
    const nextBatch = await outbox.deliveries();
    expect(nextBatch).toHaveLength(1);
    expect(nextBatch[0].entry?.boundary.operationId).toBe('qa-operation');
    expect((await readdir(outbox.root!)).filter((name) => name.endsWith('.invalid'))).toHaveLength(500);
    await outbox.acknowledge(nextBatch[0].path);
    expect(await outbox.deliveries()).toHaveLength(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
