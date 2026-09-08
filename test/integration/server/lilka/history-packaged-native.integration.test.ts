import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const runtime = process.env.LILKA_HISTORY_PACKAGED_RUNTIME;

it.skipIf(!runtime)('loads the shipped native addon and enforces read budgets on private artifacts', async () => {
  const native = createRequire(import.meta.url)(resolve(runtime!, 'native/harness-fs.node')) as {
    harnessIo(root: string, path: string, operation: string, content: string, immutable: boolean, temporary: string): Promise<string>;
  };
  const directory = await mkdtemp(join(tmpdir(), 'lilka-packaged-native-'));
  const call = async (path: string, operation: string, content = '') => JSON.parse(await native.harnessIo(
    directory, path, operation, content, false, `${crypto.randomUUID()}.tmp`,
  ));
  try {
    expect((await call('.', 'ensurePrivateRoot')).error).toBeUndefined();
    expect((await call('evidence.json', 'write', '"synthetic"')).error).toBeUndefined();
    expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"synthetic"');
    expect((await call('evidence.json', 'readBounded', '10')).error).toBeTruthy();
    expect((await call('evidence.json', 'readBounded', '0')).error).toBeTruthy();
    expect((await call('evidence.json', 'readBounded', String(16 * 1024 * 1024 + 1))).error).toBeTruthy();
    expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"synthetic"');
    expect((await call('evidence.json', 'replaceChecked', JSON.stringify({ expected: '"synthetic"', replacement: '"redacted"' }))).error).toBeUndefined();
    expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"redacted"');
    expect((await call('evidence.json', 'replaceChecked', JSON.stringify({ expected: '"synthetic"', replacement: '"stale"' }))).error).toBeTruthy();
    expect((await call('evidence.json', 'readBounded', '11')).value).toBe('"redacted"');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
