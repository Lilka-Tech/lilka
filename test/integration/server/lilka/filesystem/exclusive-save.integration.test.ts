import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFilesystemAdapter } from '@/server/lilka/filesystem/outbound/adapters/local-filesystem.adapter';
import { LocalFilesystemMapper } from '@/server/lilka/filesystem/outbound/mappers/local-filesystem.mapper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const dirs: string[] = [];
const logger = { info() {}, debug() {}, error() {}, warn() {}, setContext() {} } as never;
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
it('creates exclusively, rejects a collision without truncation, and retains regular save behavior', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-save-'));
  dirs.push(root);
  const fs = new LocalFilesystemAdapter(logger, new FileValidationService(logger), new LocalFilesystemMapper());
  const target = join(root, 'new.txt');
  await fs.writeFile(target, 'ação\n日本語', root, true);
  expect(await readFile(target, 'utf8')).toBe('ação\n日本語');
  await expect(fs.writeFile(target, 'overwrite', root, true)).rejects.toThrow();
  expect(await readFile(target, 'utf8')).toBe('ação\n日本語');
  await fs.writeFile(target, 'regular save', root);
  expect(await readFile(target, 'utf8')).toBe('regular save');
});
it('rejects traversal and a symlink outside the workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-save-'));
  dirs.push(root);
  const outside = await mkdtemp(join(tmpdir(), 'lilka-outside-'));
  dirs.push(outside);
  const fs = new LocalFilesystemAdapter(logger, new FileValidationService(logger), new LocalFilesystemMapper());
  await writeFile(join(outside, 'existing.txt'), 'untouched');
  await symlink(outside, join(root, 'escape'));
  await expect(fs.writeFile(join(root, 'escape/new.txt'), 'blocked', root, true)).rejects.toThrow();
  await expect(fs.writeFile(join(root, '../new.txt'), 'blocked', root, true)).rejects.toThrow();
  expect(await readFile(join(outside, 'existing.txt'), 'utf8')).toBe('untouched');
});
