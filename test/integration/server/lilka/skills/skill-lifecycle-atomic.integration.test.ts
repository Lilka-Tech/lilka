import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { access, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';

let db: DataSource, root: string, service: SkillMutationService;
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lilka-skill-lifecycle-'));
  db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [MarketplaceInstallationEntity, SkillEntity, SkillFileEntity, SkillGroupEntity],
    synchronize: true,
  }).initialize();
  const filesystem = new SkillFilesystemAdapter({ debug() {}, warn() {} } as never);
  Object.defineProperty(filesystem, 'skillsDir', { value: root });
  service = new SkillMutationService(db, filesystem);
});
afterEach(async () => {
  if (db?.isInitialized) await db.destroy();
  if (root) await rm(root, { recursive: true, force: true });
});
const create = (name = 'Original') =>
  service.create({ name, description: 'Original description', content: '# Original prompt', files: [{ path: 'rules/rule.md', content: 'Rule' }] });
describe('skills database and filesystem lifecycle', () => {
  it('renames without changing IDs or authored instructions and removes the old directory', async () => {
    const before = await create();
    const renamed = await service.update({ id: before.id, name: 'Renamed', description: 'New description' });
    expect(renamed?.id).toBe(before.id);
    expect(renamed?.files.map((file) => file.id).sort()).toEqual(before.files.map((file) => file.id).sort());
    expect(await exists(join(root, 'Original'))).toBe(false);
    expect(await readFile(join(root, 'Renamed', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(JSON.parse(await readFile(join(root, 'Renamed', 'manifest.json'), 'utf8'))).toMatchObject({ name: 'Renamed', description: 'New description' });
    expect(await readFile(join(root, 'Renamed', 'rules/rule.md'), 'utf8')).toBe('Rule');
  });
  it('rejects create or rename collisions without changing either resource', async () => {
    const first = await create();
    await create('Other');
    await expect(create()).rejects.toThrow('Já existe');
    await expect(service.update({ id: first.id, name: 'Other' })).rejects.toThrow('Já existe');
    expect(await db.manager.count(SkillEntity)).toBe(2);
    expect((await readdir(root)).sort()).toEqual(['Original', 'Other']);
  });
  it('reuses identical files from another database without overwriting changed content', async () => {
    const first = await create();
    await db.manager.delete(SkillEntity, first.id);
    const restored = await create();
    expect(restored.id).not.toBe(first.id);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    await db.manager.delete(SkillEntity, restored.id);
    await expect(service.create({ name: 'Original', description: 'Different description', content: 'Different prompt' })).rejects.toThrow('destino');
    expect(await db.manager.count(SkillEntity)).toBe(0);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
  });

  it('rejects blank renames and file collisions while preserving the skill', async () => {
    const skill = await create();
    await expect(service.update({ id: skill.id, name: '   ' })).rejects.toThrow();
    const file = skill.files.find((item) => item.path === 'rules/rule.md')!;
    await expect(service.changeFile({ fileId: file.id, path: 'SKILL.md' })).rejects.toThrow('Já existe');
    expect((await db.manager.findOneByOrFail(SkillEntity, { id: skill.id })).name).toBe('Original');
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
  });

  it('preserves plugin-owned skills and files when direct mutations are denied', async () => {
    const skill = await create();
    await db.manager.update(SkillEntity, skill.id, { originCapabilityId: '00000000-0000-4000-8000-000000000001' });
    await expect(service.update({ id: skill.id, name: 'Forbidden' })).rejects.toThrow('read-only');
    await expect(service.remove(skill.id)).rejects.toThrow('read-only');
    await expect(service.changeFile({ fileId: skill.files[0].id, content: 'Forbidden' })).rejects.toThrow('read-only');
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(await db.manager.count(SkillEntity)).toBe(1);
  });

  it('rolls back database creation when filesystem validation fails', async () => {
    await expect(service.create({ name: '../outside', description: 'Invalid resource' })).rejects.toThrow();
    expect(await db.manager.count(SkillEntity)).toBe(0);
    expect(await db.manager.count(SkillFileEntity)).toBe(0);
    expect(await readdir(root)).toEqual([]);
  });
  it.each(['rename', 'delete', 'file'])('restores database and files if %s commit fails', async (mode) => {
    const skill = await create();
    const runner = db.createQueryRunner();
    const commit = runner.commitTransaction;
    runner.commitTransaction = async () => {
      throw new Error('Injected commit failure');
    };
    try {
      await expect(
        mode === 'rename'
          ? service.update({ id: skill.id, name: 'Renamed' })
          : mode === 'delete'
            ? service.remove(skill.id)
            : service.changeFile({ fileId: skill.files.find((file) => file.path === 'SKILL.md')!.id, content: 'Changed' }),
      ).rejects.toThrow('Injected commit failure');
    } finally {
      runner.commitTransaction = commit;
    }
    expect((await db.manager.findOneByOrFail(SkillEntity, { id: skill.id })).name).toBe('Original');
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(await readdir(root)).toEqual(['Original']);
  });
  it('renames and deletes files and then deletes the skill without stale files', async () => {
    const skill = await create();
    const rule = skill.files.find((file) => file.path === 'rules/rule.md')!;
    await service.changeFile({ fileId: rule.id, path: 'rules/new.md', content: 'New rule' });
    expect(await exists(join(root, 'Original', 'rules/rule.md'))).toBe(false);
    expect(await readFile(join(root, 'Original', 'rules/new.md'), 'utf8')).toBe('New rule');
    await service.changeFile({ fileId: rule.id, remove: true });
    expect(await exists(join(root, 'Original', 'rules/new.md'))).toBe(false);
    await service.remove(skill.id);
    expect(await db.manager.count(SkillEntity)).toBe(0);
    expect(await db.manager.count(SkillFileEntity)).toBe(0);
    expect(await readdir(root)).toEqual([]);
  });
});

describe('marketplace skill identity and atomic replacement', () => {
  const source = { catalogId: 'publisher/repository/skill/demo', version: '1.0.0', digest: 'a'.repeat(64) };
  const payload = {
    name: 'Original',
    description: 'Catalog description',
    files: [
      { path: 'SKILL.md', content: 'CATALOG' },
      { path: 'references/guide.md', content: 'REFERENCE' },
    ],
    source,
  };
  it('preserves local homonyms, repeats by ID, updates files exactly, and forgets only the removed target', async () => {
    const local = await create();
    const first = await service.importFiles(payload);
    expect(first.skillId).not.toBe(local.id);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(await service.importFiles(payload)).toEqual(first);
    expect(await db.manager.count(SkillEntity)).toBe(2);
    await expect(service.importFiles({ ...payload, source: { ...source, digest: 'b'.repeat(64) } })).rejects.toThrow('digest');
    expect(
      await service.importFiles({
        ...payload,
        source: { ...source, version: '1.0.1', digest: 'b'.repeat(64) },
        files: [{ path: 'SKILL.md', content: 'UPDATED' }],
      }),
    ).toEqual(first);
    const installed = await db.manager.findOneByOrFail(SkillEntity, { id: first.skillId });
    expect(await readFile(join(root, installed.name, 'SKILL.md'), 'utf8')).toBe('UPDATED');
    expect(await exists(join(root, installed.name, 'references/guide.md'))).toBe(false);
    await service.remove(first.skillId);
    expect(await db.manager.count(MarketplaceInstallationEntity)).toBe(0);
    expect(await exists(join(root, installed.name))).toBe(false);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect((await service.importFiles(payload)).skillId).not.toBe(first.skillId);
  });
  it('rolls back imported files, metadata, and ledger together when commit fails', async () => {
    const first = await service.importFiles(payload);
    const runner = db.createQueryRunner();
    const original = runner.commitTransaction;
    runner.commitTransaction = async () => {
      throw new Error('Commit failed');
    };
    try {
      await expect(
        service.importFiles({ ...payload, source: { ...source, version: '2.0.0' }, files: [{ path: 'SKILL.md', content: 'BROKEN' }] }),
      ).rejects.toThrow('Commit failed');
    } finally {
      runner.commitTransaction = original;
    }
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('CATALOG');
    expect((await db.manager.findOneByOrFail(MarketplaceInstallationEntity, { catalogId: source.catalogId })).version).toBe('1.0.0');
    expect((await db.manager.findOneByOrFail(SkillEntity, { id: first.skillId })).promptTemplate).toBe('CATALOG');
  });
});
