import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));
async function root() {
  const value = await mkdtemp(join(tmpdir(), 'lilka-portable-fs-'));
  roots.push(value);
  return value;
}

describe('PortableFilesystem', () => {
  it('atomically replaces UTF-8 documents', async () => {
    const boundary = await root();
    const filesystem = new PortableFilesystem();
    await filesystem.writeTextAtomic(boundary, 'guides/architecture/overview.md', 'old\n');
    await filesystem.writeTextAtomic(boundary, 'guides/architecture/overview.md', 'new\n');
    expect(await filesystem.readText(boundary, 'guides/architecture/overview.md')).toBe('new\n');
    expect((await filesystem.list(boundary, 'guides')).some((path) => path.endsWith('.tmp'))).toBe(false);
  });

  it('rejects traversal and symlinks that escape the boundary', async () => {
    const boundary = await root();
    const outside = await root();
    await mkdir(join(boundary, 'guides'));
    await writeFile(join(outside, 'secret.md'), 'secret');
    await symlink(join(outside, 'secret.md'), join(boundary, 'guides', 'external.md'));
    await expect(new PortableFilesystem().readText(boundary, '../secret.md')).rejects.toThrow('Unsafe');
    await expect(new PortableFilesystem().readText(boundary, 'guides/external.md')).rejects.toThrow('escapes');
  });

  it('allows an internal symlink once and deduplicates the canonical target', async () => {
    const boundary = await root();
    await mkdir(join(boundary, 'guides'));
    await writeFile(join(boundary, 'guides', 'real.md'), 'guide');
    await symlink(join(boundary, 'guides', 'real.md'), join(boundary, 'guides', 'alias.md'));
    expect(await new PortableFilesystem().readText(boundary, 'guides/alias.md')).toBe('guide');
    const files = await new PortableFilesystem().list(boundary, 'guides');
    expect(files).toHaveLength(1);
  });

  it('never exposes a partial target when a replacement succeeds', async () => {
    const boundary = await root();
    const filesystem = new PortableFilesystem();
    await filesystem.writeTextAtomic(boundary, 'agents.md', 'complete\n');
    expect(await readFile(join(boundary, 'agents.md'), 'utf8')).toBe('complete\n');
  });
});
