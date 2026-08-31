import { afterEach, describe, expect, it } from 'bun:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NativePluginStorageService } from '@/server/lilka/plugins/outbound/native-plugin-storage.service';

const roots: string[] = [];
async function root() {
  const value = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-plugin-storage-'));
  roots.push(value);
  return value;
}
afterEach(async () => {
  delete process.env.LILKA_PLUGIN_STORAGE_PATH;
  await Promise.all(roots.splice(0).map((value) => fs.rm(value, { recursive: true, force: true })));
});

describe('NativePluginStorageService', () => {
  it('produces a stable digest independent of the source directory', async () => {
    const first = await root();
    const second = await root();
    for (const value of [first, second]) {
      await fs.mkdir(path.join(value, 'skills'), { recursive: true });
      await fs.writeFile(path.join(value, 'skills', 'SKILL.md'), 'same');
    }
    const storage = new NativePluginStorageService();
    expect(await storage.digest(first)).toBe(await storage.digest(second));
  });

  it('rejects symlinks while staging a directory', async () => {
    const source = await root();
    const destination = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = destination;
    await fs.writeFile(path.join(source, 'real.txt'), 'data');
    await fs.symlink(path.join(source, 'real.txt'), path.join(source, 'link.txt'));
    await expect(new NativePluginStorageService().stage(source)).rejects.toThrow('symlinks are not allowed');
  });
});
