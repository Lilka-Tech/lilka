import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TigManifestDriverService } from '@/server/lilka/tig/domain/services/tig-manifest-driver.service';

describe('TigManifestDriverService', () => {
  const roots: string[] = [];
  const create = async () => { const path = await mkdtemp(join(tmpdir(), 'lilka-tig-manifest-')); roots.push(path); return path; };
  afterEach(async () => { await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

  it('captures content and symlinks deterministically without reading excluded repositories', async () => {
    const storage = await create();
    const source = await create();
    await writeFile(join(source, 'common.txt'), 'common\n');
    await symlink('common.txt', join(source, 'link.txt'));
    await mkdir(join(source, 'repo'));
    await writeFile(join(source, 'repo', 'secret.txt'), 'ignored');
    const driver = new TigManifestDriverService({ storageRoot: () => storage } as never);
    const first = await driver.capture(source, ['repo']);
    const second = await driver.capture(source, ['repo']);
    expect(first.treeHash).toBe(second.treeHash);
    expect(first.entries.map((entry) => entry.path)).toEqual(['common.txt', 'link.txt']);
    const target = join(await create(), 'materialized');
    await driver.materialize(first, target);
    expect(await readFile(join(target, 'common.txt'), 'utf8')).toBe('common\n');
    expect(await readlink(join(target, 'link.txt'))).toBe('common.txt');
  });

  it('three-way merges independent text edits and reports binary conflicts', async () => {
    const storage = await create();
    const source = await create();
    const driver = new TigManifestDriverService({ storageRoot: () => storage } as never);
    await writeFile(join(source, 'text.txt'), 'one\ntwo\nthree\n');
    await writeFile(join(source, 'binary.dat'), Buffer.from([0, 1]));
    const base = await driver.capture(source);
    await writeFile(join(source, 'text.txt'), 'ONE\ntwo\nthree\n');
    await writeFile(join(source, 'binary.dat'), Buffer.from([0, 2]));
    const current = await driver.capture(source);
    await writeFile(join(source, 'text.txt'), 'one\ntwo\nTHREE\n');
    await writeFile(join(source, 'binary.dat'), Buffer.from([0, 3]));
    const incoming = await driver.capture(source);
    const result = await driver.merge(base, current, incoming);
    expect(result.manifest).toBeNull();
    expect(result.conflicts).toEqual(['binary.dat']);
    const textOnly = await driver.merge(
      { ...base, entries: base.entries.filter((entry) => entry.path === 'text.txt') },
      { ...current, entries: current.entries.filter((entry) => entry.path === 'text.txt') },
      { ...incoming, entries: incoming.entries.filter((entry) => entry.path === 'text.txt') },
    );
    expect(textOnly.conflicts).toEqual([]);
    const target = join(await create(), 'merged');
    await driver.materialize(textOnly.manifest!, target);
    expect(await readFile(join(target, 'text.txt'), 'utf8')).toBe('ONE\ntwo\nTHREE\n');
  });
});
