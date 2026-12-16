import { describe, expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import lockfile from 'proper-lockfile';
import { WhisperModelStore } from '@/server/lilka/tools/application/services/whisper-model-store';

const payload = new TextEncoder().encode('synthetic public checkpoint');
const hash = createHash('sha256').update(payload).digest('hex');
const catalog = { tiny: `https://official.invalid/${hash}/tiny.pt`, alias: `https://official.invalid/${hash}/tiny.pt` };
test('a compromised publication lock reports failure and preserves the existing checkpoint', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-lock-compromised-'));
  let handlerProvided = false;
  const lock = spyOn(lockfile, 'lock').mockImplementation(async (_path: any, options: any) => {
    handlerProvided = typeof options.onCompromised === 'function';
    options.onCompromised?.(new Error('Synthetic lock compromise'));
    return async () => {};
  });
  try {
    await writeFile(join(dir, 'tiny.pt'), 'original corrupt checkpoint');
    const store = new WhisperModelStore(dir, (async () => new Response(payload)) as typeof fetch, catalog);
    await store.start('tiny');
    const state = (await settled(store))[0];
    expect(handlerProvided).toBe(true);
    expect(state.downloading).toBe(false);
    expect(state.available).toBe(false);
    expect(state.error).toBeTruthy();
    expect(await readFile(join(dir, 'tiny.pt'), 'utf8')).toBe('original corrupt checkpoint');
    expect(await readdir(dir)).toEqual(['tiny.pt']);
  } finally {
    lock.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});
async function settled(store: WhisperModelStore) {
  for (let i = 0; i < 200; i++) {
    const list = await store.list();
    if (!list.some((x) => x.downloading)) return list;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('Download did not settle');
}
describe('Whisper explicit checkpoint store', () => {
  test('missing runtime never downloads; aliases serialize and publish checksum verified bytes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'voice-store-'));
    let calls = 0;
    try {
      const store = new WhisperModelStore(
        dir,
        (async () => {
          calls++;
          return new Response(payload);
        }) as typeof fetch,
        catalog,
      );
      await expect(store.requirePath('tiny')).rejects.toThrow('explicitly download');
      expect(calls).toBe(0);
      await Promise.all([store.start('tiny'), store.start('alias')]);
      expect((await settled(store)).every((x) => x.available)).toBe(true);
      expect(calls).toBe(1);
      expect(await readFile(await store.requirePath('tiny'), 'utf8')).toBe('synthetic public checkpoint');
      const verification = spyOn(store as unknown as { verifyPath(input: unknown): Promise<string | null> }, 'verifyPath');
      await Promise.all([store.availablePath('tiny'), store.availablePath('alias'), store.availablePath('tiny')]);
      expect(verification).toHaveBeenCalledTimes(1);
      await writeFile(join(dir, 'tiny.pt'), 'changed checkpoint');
      expect(await store.availablePath('tiny')).toBeNull();
      verification.mockRestore();
      await expect(store.start('../escape')).rejects.toThrow('Unsupported');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  test('checksum failure and cancel remove only own partial; explicit retry repairs corrupt cache with backup', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'voice-store-'));
    try {
      const store = new WhisperModelStore(dir, (async () => new Response('bad')) as typeof fetch, catalog);
      await store.start('tiny');
      expect((await settled(store))[0].error).toContain('checksum');
      expect(await readdir(dir)).toEqual([]);
      const cancelled = new WhisperModelStore(
        dir,
        (async (_url, options) => {
          options?.signal?.throwIfAborted();
          await new Promise((_, reject) => options?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
          return new Response(payload);
        }) as typeof fetch,
        catalog,
      );
      await cancelled.start('tiny');
      cancelled.cancel('tiny');
      expect((await settled(cancelled))[0].error).toBe('Download cancelled');
      expect(await readdir(dir)).toEqual([]);
      await writeFile(join(dir, 'tiny.pt'), 'existing');
      const valid = new WhisperModelStore(dir, (async () => new Response(payload)) as typeof fetch, catalog);
      await valid.start('tiny');
      expect((await settled(valid))[0].available).toBe(true);
      expect(await readFile(join(dir, 'tiny.pt'), 'utf8')).toBe('synthetic public checkpoint');
      const backup = (await readdir(dir)).filter((name) => name.includes('.corrupt-'));
      expect(backup.length).toBe(1);
      expect(await readFile(join(dir, backup[0]), 'utf8')).toBe('existing');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

test('negative verification is cached by signature and invalidated on change; concurrent publishers preserve valid weights', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-repair-'));
  try {
    await writeFile(join(dir, 'tiny.pt'), 'corrupt');
    const a = new WhisperModelStore(dir, (async () => new Response(payload)) as typeof fetch, catalog);
    const b = new WhisperModelStore(dir, (async () => new Response(payload)) as typeof fetch, catalog);
    const hashing = spyOn(a as unknown as { hashCheckpoint(file: unknown): Promise<string> }, 'hashCheckpoint');
    expect(await a.availablePath('tiny')).toBeNull();
    await Promise.all([a.list(), a.list(), a.availablePath('alias')]);
    expect(hashing).toHaveBeenCalledTimes(1);
    await writeFile(join(dir, 'tiny.pt'), 'new corrupt content');
    expect(await a.availablePath('tiny')).toBeNull();
    expect(hashing).toHaveBeenCalledTimes(2);
    await Promise.all([a.start('tiny'), b.start('alias')]);
    await Promise.all([settled(a), settled(b)]);
    expect(await a.availablePath('tiny')).toBe(join(dir, 'tiny.pt'));
    const names = await readdir(dir);
    const backups = names.filter((name) => name.includes('.corrupt-'));
    expect(backups.length).toBe(1);
    expect(await readFile(join(dir, backups[0]), 'utf8')).toBe('new corrupt content');
    expect(names.some((name) => name.endsWith('.partial') || name.endsWith('.lock'))).toBe(false);
    hashing.mockRestore();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('independent processes serialize repair and preserve exactly one corrupt backup', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-process-'));
  try {
    await writeFile(join(dir, 'tiny.pt'), 'corrupt original');
    const source = `import { WhisperModelStore } from './src/server/lilka/tools/application/services/whisper-model-store';
      const data=new TextEncoder().encode('synthetic public checkpoint');
      const store=new WhisperModelStore(process.argv[1], async()=>{await new Promise(r=>setTimeout(r,20));return new Response(data);},${JSON.stringify(catalog)});
      await store.start('tiny');
      for(let i=0;i<500;i++){const state=(await store.list())[0];if(!state.downloading){if(!state.available)throw new Error(state.error||'unavailable');process.exit(0);}await new Promise(r=>setTimeout(r,5));}throw new Error('timeout');`;
    const processes = [0, 1].map(() => Bun.spawn([process.execPath, '-e', source, dir], { stdout: 'pipe', stderr: 'pipe' }));
    expect(await Promise.all(processes.map((child) => child.exited))).toEqual([0, 0]);
    expect(await readFile(join(dir, 'tiny.pt'), 'utf8')).toBe('synthetic public checkpoint');
    const backups = (await readdir(dir)).filter((name) => name.includes('.corrupt-'));
    expect(backups.length).toBe(1);
    expect(await readFile(join(dir, backups[0]), 'utf8')).toBe('corrupt original');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
