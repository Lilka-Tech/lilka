import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import path from 'node:path';

test('D04 owned SIGKILL after atomic FS commit leaves outbox; fresh process converges and next pass writes nothing', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'd04-')),
    scopeId = randomUUID();
  const children: ChildProcess[] = [];
  function launch(mode: string) {
    const child = spawn(
      process.execPath,
      [
        '--no-env-file',
        '--tsconfig-override',
        path.join(process.cwd(), 'tsconfig.json'),
        path.resolve(import.meta.dir, '../../fixtures/datasets/memory-outbox-crash-child.ts'),
        mode,
        root,
        scopeId,
      ],
      { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    children.push(child);
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
      child.once('exit', (code, signal) => resolve({ code, signal })),
    );
    let output = '',
      errors = '';
    const ready = new Promise<Record<string, any>>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('D04_CHILD_TIMEOUT:' + errors)), 12000);
      child.stdout!.on('data', (chunk) => {
        output += chunk.toString();
        if (Buffer.byteLength(output) > 8192) {
          clearTimeout(timer);
          reject(Error('D04_OUTPUT_CAP'));
        } else if (output.includes('\n')) {
          clearTimeout(timer);
          try {
            resolve(JSON.parse(output.slice(0, output.indexOf('\n'))));
          } catch (error) {
            reject(error);
          }
        }
      });
      child.stderr!.on('data', (chunk) => {
        errors = (errors + chunk.toString()).slice(-8192);
      });
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', () => {
        clearTimeout(timer);
        if (!output.includes('\n')) reject(Error('D04_CHILD_EARLY_EXIT:' + errors));
      });
    });
    return { child, exited, ready };
  }
  try {
    const held = launch('hold'),
      proof = await held.ready;
    expect(proof.phase).toBe('filesystem-committed-before-checkpoint-and-ack');
    expect(proof.pid).toBe(held.child.pid);
    expect(held.child.exitCode).toBeNull();
    const actualFile = await realpath(proof.file),
      relative = path.relative(await realpath(root), actualFile);
    expect(relative.length).toBeGreaterThan(0);
    expect(relative.startsWith('..')).toBe(false);
    expect(path.isAbsolute(relative)).toBe(false);
    const document = await readFile(actualFile, 'utf8');
    expect(document).toContain('D04_COMMITTED_FILE_π🙂');
    expect(createHash('sha256').update(document).digest('hex')).toBe(proof.sha256);
    const independent = new Database(path.join(root, 'memory.sqlite'), { readonly: true });
    try {
      const rows = independent.query('SELECT revision FROM native_memory_outbox').all();
      expect(rows).toEqual([{ revision: proof.revision }]);
    } finally {
      independent.close();
    }
    expect(held.child.kill('SIGKILL')).toBe(true);
    expect(await held.exited).toEqual({ code: null, signal: 'SIGKILL' });
    const fresh = launch('recover'),
      recovered = await fresh.ready;
    expect(await fresh.exited).toEqual({ code: 0, signal: null });
    expect(recovered.pid).not.toBe(proof.pid);
    expect(recovered.beforeId).toBe(proof.recordId);
    expect(recovered.recordId).toBe(proof.recordId);
    expect(recovered.revision).toBe(proof.revision);
    expect(recovered.body).toBe('D04_COMMITTED_FILE_π🙂');
    expect(recovered.sha256).toBe(proof.sha256);
    expect(recovered.outbox).toEqual([]);
    expect(recovered.noopWrites).toBe(0);
  } finally {
    for (const child of children)
      if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            child.removeListener('exit', done);
            reject(Error('D04_OWNED_CHILD_EXIT_UNCONFIRMED:' + child.pid));
          }, 3000);
          function done() {
            clearTimeout(timer);
            resolve();
          }
          child.once('exit', done);
          child.kill('SIGKILL');
        });
      }
    await rm(root, { recursive: true, force: true });
  }
}, 35000);
