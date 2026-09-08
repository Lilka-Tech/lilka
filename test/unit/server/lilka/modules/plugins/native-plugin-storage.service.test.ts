import { afterEach, describe, expect, it } from 'bun:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NativePluginStorageService } from '@/server/lilka/plugins/outbound/native-plugin-storage.service';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';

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
  it('excludes Git internals from staged plugin content and its portable digest', async () => {
    const source = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = await root();
    await fs.mkdir(path.join(source, '.codex-plugin'));
    await fs.writeFile(path.join(source, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'git-root', version: '1.0.0' }));
    const storage = new NativePluginStorageService();
    const expectedDigest = await storage.digest(source);
    await fs.mkdir(path.join(source, '.git'));
    await fs.writeFile(path.join(source, '.git/config'), 'QA_PRIVATE_REPOSITORY_CONFIGURATION');
    const staged = await storage.stage(source);
    try {
      expect(
        await fs.access(path.join(staged.root, '.git')).then(
          () => true,
          () => false,
        ),
      ).toBe(false);
      expect(await storage.digest(staged.root)).toBe(expectedDigest);
      expect(await storage.digest(source)).toBe(expectedDigest);
    } finally {
      await staged.cleanup();
    }
  });

  it.each(['', 'package/'])('keeps a minimal archived plugin readable with wrapper %s', async (prefix) => {
    const source = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = await root();
    const JSZip = await loadJsZip();
    const archive = new JSZip();
    archive.file(prefix + '.codex-plugin/plugin.json', JSON.stringify({ name: 'archive', version: '1.0.0' }));
    archive.file(prefix + '.git/config', 'QA_PRIVATE_GIT_CONFIGURATION');
    const zip = path.join(source, 'plugin.zip');
    await fs.writeFile(zip, await archive.generateAsync({ type: 'nodebuffer' }));
    const staged = await new NativePluginStorageService().stage(zip);
    try {
      expect(JSON.parse(await fs.readFile(path.join(staged.root, '.codex-plugin/plugin.json'), 'utf8')).name).toBe('archive');
      expect(
        await fs.access(path.join(staged.root, '.git')).then(
          () => true,
          () => false,
        ),
      ).toBe(false);
    } finally {
      await staged.cleanup();
    }
  });

  it.each(['.codex-plugin', '.claude-plugin'])('preserves a minimal plugin root containing only %s', async (manifestDirectory) => {
    const source = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = await root();
    await fs.mkdir(path.join(source, manifestDirectory));
    await fs.writeFile(path.join(source, manifestDirectory, 'plugin.json'), JSON.stringify({ name: 'minimal', version: '1.0.0' }));
    const storage = new NativePluginStorageService();
    const staged = await storage.stage(source);
    try {
      expect(await storage.digest(staged.root)).toBe(await storage.digest(source));
      expect(JSON.parse(await fs.readFile(path.join(staged.root, manifestDirectory, 'plugin.json'), 'utf8')).name).toBe('minimal');
    } finally {
      await staged.cleanup();
    }
  });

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

  it('rejects symlinks that escape the plugin root while staging a directory', async () => {
    const source = await root();
    const destination = await root();
    const outside = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = destination;
    await fs.writeFile(path.join(outside, 'secret.txt'), 'data');
    await fs.symlink(path.join(outside, 'secret.txt'), path.join(source, 'link.txt'));
    await expect(new NativePluginStorageService().stage(source)).rejects.toThrow('symlink escapes root');
  });

  it('materializes in-root symlinks while staging a directory', async () => {
    const source = await root();
    const destination = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = destination;
    await fs.writeFile(path.join(source, 'CLAUDE.md'), '# Agent guide');
    await fs.symlink(path.join(source, 'CLAUDE.md'), path.join(source, 'AGENTS.md'));
    const staged = await new NativePluginStorageService().stage(source);
    try {
      const agents = await fs.readFile(path.join(staged.root, 'AGENTS.md'), 'utf8');
      const stat = await fs.lstat(path.join(staged.root, 'AGENTS.md'));
      expect(agents).toBe('# Agent guide');
      expect(stat.isSymbolicLink()).toBe(false);
    } finally {
      await staged.cleanup();
    }
  });
});
