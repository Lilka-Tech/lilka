import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { HookLifecycleTraceWriter } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer';
import { createLilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

it('recovers events never accepted by the trace writer and terminal delivery after a new backend boot', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-hook-outbox-'));
  const previous = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  const databasePath = join(directory, 'restart.sqlite');
  let harness: Awaited<ReturnType<typeof createLilkaAppHarness>> | undefined;
  let app: Awaited<ReturnType<typeof createLilkaAppHarness>>['app'] | undefined;
  try {
    harness = await createLilkaAppHarness({ skipSeeds: true, listen: false, dataDir: directory, databasePath });
    app = harness.app;
    const db = app.get(DataSource);
    const project = await db.getRepository('ProjectEntity').save({ name: 'Durable hook delivery QA' });
    let appendAttempts = 0;
    const writer = new HookLifecycleTraceWriter(db, {
      appendExecutionEvent: async () => {
        appendAttempts++;
        throw new Error('QA_WRITER_UNAVAILABLE_BEFORE_APPEND');
      },
    } as any);
    const boundary: any = {
      boundary: 'tool',
      phase: 'after',
      operationId: randomUUID(),
      runId: randomUUID(),
      projectId: project.id,
    };
    const runtime: any = {
      hookExecutionId: randomUUID(),
      actionExecutionId: randomUUID(),
      actionId: randomUUID(),
      attempt: 1,
      status: 'completed',
      event: 'tool_calling_after',
      metadata: { api_key: 'QA_PRIVATE_MARKER_DO_NOT_PERSIST' },
    };
    await expect(writer.record(runtime, boundary)).rejects.toThrow('QA_WRITER_UNAVAILABLE');
    await expect(writer.flush({ ...boundary, boundary: 'run', phase: 'after' })).rejects.toThrow('QA_WRITER_UNAVAILABLE');
    expect(appendAttempts).toBe(2);
    expect((await db.query("SELECT * FROM trace_event_entity WHERE type='hook.action.completed'")).length).toBe(0);
    const root = `${databasePath}.hook-trace-outbox`;
    const pending = await readdir(root);
    expect(pending).toHaveLength(2);
    for (const name of pending) {
      expect((await stat(join(root, name))).mode & 0o777).toBe(0o600);
      expect(await readFile(join(root, name), 'utf8')).not.toContain('QA_PRIVATE_MARKER_DO_NOT_PERSIST');
    }
    const corrupt = join(root, `0-0000000000-${randomUUID()}.json`);
    await writeFile(corrupt, '{invalid', { mode: 0o600 });
    await harness.close();
    harness = undefined;
    app = undefined;
    // A fresh dependency graph automatically drains the outbox; no replay of record(), no hook executor.
    harness = await createLilkaAppHarness({ skipSeeds: true, listen: false, dataDir: directory, databasePath });
    app = harness.app;
    const reopened = app.get(DataSource);
    expect((await reopened.query("SELECT * FROM trace_event_entity WHERE type='hook.action.completed'")).length).toBe(1);
    expect((await reopened.query('SELECT status FROM execution_trace_entity WHERE generationRunId=?', [boundary.runId]))[0].status).toBe('completed');
    expect(await readdir(root)).toHaveLength(1);
    expect((await readdir(root))[0]).toBe(`${corrupt.split('/').at(-1)}.invalid`);
    await rm(`${corrupt}.invalid`);
    await app.get(HookLifecycleTraceWriter).recoverPending();
    expect(await readdir(root)).toHaveLength(0);
    expect((await reopened.query("SELECT * FROM trace_event_entity WHERE type='hook.action.completed'")).length).toBe(1);
  } finally {
    await harness?.close();
    if (previous === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);

it('delivers only diagnostics after the staging process is killed without shutdown handlers', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-hook-outbox-kill-'));
  const previous = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = directory;
  const databasePath = join(directory, 'crash.sqlite');
  let harness: Awaited<ReturnType<typeof createLilkaAppHarness>> | undefined;
  let app: Awaited<ReturnType<typeof createLilkaAppHarness>>['app'] | undefined;
  let child: ReturnType<typeof spawn> | undefined;
  try {
    harness = await createLilkaAppHarness({ skipSeeds: true, listen: false, dataDir: directory, databasePath });
    app = harness.app;
    const project = await app.get(DataSource).getRepository('ProjectEntity').save({ name: 'Abrupt crash delivery QA' });
    await harness.close();
    harness = undefined;
    app = undefined;
    const boundary = {
      boundary: 'tool',
      phase: 'after',
      operationId: randomUUID(),
      runId: randomUUID(),
      projectId: project.id,
    };
    const input = join(directory, 'synthetic-input.json');
    await writeFile(
      input,
      JSON.stringify({
        database: databasePath,
        boundary,
        runtime: {
          hookExecutionId: randomUUID(),
          actionId: randomUUID(),
          status: 'completed',
          attempt: 1,
          event: 'tool_calling_after',
        },
      }),
      { mode: 0o600 },
    );
    child = spawn(process.execPath, ['test/fixtures/hook-outbox-crash.ts', input], { stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Crash fixture did not stage')), 10_000);
      child!.once('error', reject);
      child!.once('exit', () => {
        clearTimeout(timer);
        reject(new Error('Crash fixture exited before staging'));
      });
      child!.stdout!.on('data', (data) => {
        if (String(data).includes('DURABLE')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    expect((await exited)[1]).toBe('SIGKILL');
    child = undefined;
    expect(await readdir(`${databasePath}.hook-trace-outbox`)).toHaveLength(2);
    harness = await createLilkaAppHarness({ skipSeeds: true, listen: false, dataDir: directory, databasePath });
    app = harness.app;
    const db = app.get(DataSource);
    expect((await db.query("SELECT * FROM trace_event_entity WHERE type='hook.action.completed'")).length).toBe(1);
    expect((await db.query('SELECT status FROM execution_trace_entity WHERE generationRunId=?', [boundary.runId]))[0].status).toBe('completed');
    expect(await readdir(`${databasePath}.hook-trace-outbox`)).toHaveLength(0);
  } finally {
    child?.kill('SIGKILL');
    await harness?.close();
    if (previous === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);

it('rejects before trace delivery when durable staging cannot be written', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-hook-outbox-denied-'));
  try {
    const database = join(directory, 'runtime.sqlite');
    await writeFile(`${database}.hook-trace-outbox`, 'not a directory');
    let writes = 0;
    const writer = new HookLifecycleTraceWriter(
      { options: { database } } as DataSource,
      {
        appendExecutionEvent: async () => {
          writes++;
        },
      } as ExecutionTraceService,
    );
    await expect(
      writer.record(
        { hookExecutionId: 'qa' } as any,
        {
          boundary: 'turn',
          phase: 'before',
          operationId: 'qa',
          projectId: 'qa',
        } as any,
      ),
    ).rejects.toThrow();
    expect(writes).toBe(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
