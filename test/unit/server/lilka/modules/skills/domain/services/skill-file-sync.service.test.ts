import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { DataSource, EntitySchema } from 'typeorm';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillFileSyncService', () => {
  it('uses the bootstrap snapshot without package repository reads and rechecks a real source-review marker', async () => {
    const calls: unknown[][] = [];
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [] }).initialize();
    const unexpectedRead = async () => {
      throw new Error('BOOTSTRAP_PACKAGE_REPOSITORY_READ');
    };
    const service = new SkillFileSyncService(
      createPinoLoggerMock() as any,
      { findById: unexpectedRead } as any,
      { findBySkillId: unexpectedRead } as any,
      {
        syncSkillToFilesystem: async (...args: unknown[]) => {
          calls.push(args);
        },
      } as any,
      db,
    );
    const skill = { id: 'one', name: 'One', files: [{ path: 'SKILL.md', content: 'safe' }] } as any;
    try {
      await db.query('CREATE TABLE memory_skill_source_review(skill_id TEXT PRIMARY KEY)');
      await service.syncSnapshotToFilesystem(skill, { reuseIdentical: true });
      expect(calls).toEqual([['One', [{ path: 'SKILL.md', content: 'safe' }], { reuseIdentical: true }]]);
      // A review of another package must not revoke this snapshot.
      await db.query('INSERT INTO memory_skill_source_review VALUES(?)', ['other']);
      await service.syncSnapshotToFilesystem(skill, { reuseIdentical: true });
      expect(calls).toHaveLength(2);
      await db.query('INSERT INTO memory_skill_source_review VALUES(?)', [skill.id]);
      await expect(service.syncSnapshotToFilesystem(skill, { reuseIdentical: true })).rejects.toThrow(
        'Skill procedure requires review after supporting source deletion or revision',
      );
      expect(calls).toHaveLength(2);
    } finally {
      await db.destroy();
    }
  });

  it('rejects stale, revoked or foreign supporting-source bindings before writing a bootstrap snapshot', async () => {
    // Only the metadata selected by the production guard is mapped. No history
    // body is available to hydrate, and package repository reads are forbidden.
    const sourceSchema = new EntitySchema({
      name: 'HistorySourceEntity',
      target: HistorySourceEntity,
      tableName: 'history_source_entity',
      columns: {
        id: { type: String, primary: true },
        principalId: { type: String },
        hash: { type: String },
        projectId: { type: String, nullable: true },
        state: { type: String },
      },
    });
    const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [sourceSchema], synchronize: true }).initialize();
    const calls: unknown[][] = [];
    const unexpectedRead = async () => {
      throw new Error('BOOTSTRAP_PACKAGE_REPOSITORY_READ');
    };
    const service = new SkillFileSyncService(
      createPinoLoggerMock() as any,
      { findById: unexpectedRead } as any,
      { findBySkillId: unexpectedRead } as any,
      {
        syncSkillToFilesystem: async (...args: unknown[]) => {
          calls.push(args);
        },
      } as any,
      db,
    );
    const skill = { id: 'one', name: 'One', files: [{ path: 'SKILL.md', content: 'safe' }] } as any;
    try {
      await db.query('CREATE TABLE skill_learning_sources(skill_id TEXT PRIMARY KEY,payload TEXT)');
      await db.query('INSERT INTO skill_learning_sources VALUES(?,?)', [
        skill.id,
        JSON.stringify([{ id: 'source', principalId: 'owner', hash: 'original', projectId: 'project' }]),
      ]);
      await db.query('INSERT INTO history_source_entity VALUES(?,?,?,?,?)', ['source', 'owner', 'original', 'project', 'available']);
      await service.syncSnapshotToFilesystem(skill);
      expect(calls).toHaveLength(1);
      for (const [principal, hash, project, state] of [
        ['owner', 'original', 'project', 'deleted'],
        ['owner', 'changed', 'project', 'available'],
        ['foreign', 'original', 'project', 'available'],
        ['owner', 'original', 'foreign-project', 'available'],
      ]) {
        await db.query('UPDATE history_source_entity SET principalId=?,hash=?,projectId=?,state=? WHERE id=?', [principal, hash, project, state, 'source']);
        await expect(service.syncSnapshotToFilesystem(skill)).rejects.toThrow('Skill procedure requires review after supporting source deletion or revision');
        expect(calls).toHaveLength(1);
      }
      await db.query('DELETE FROM history_source_entity');
      await expect(service.syncSnapshotToFilesystem(skill)).rejects.toThrow('requires review');
      expect(calls).toHaveLength(1);
    } finally {
      await db.destroy();
    }
  });

  it('rejects parent directory traversal in relative paths', async () => {
    const service = new SkillFileSyncService(createPinoLoggerMock() as any, {} as any, {} as any, {} as any);

    expect(() => service.assertSafeRelativePath('../SKILL.md')).toThrow('File path cannot contain ".."');
    expect(() => service.assertSafeRelativePath('/tmp/SKILL.md')).toThrow('File path must be relative');
    expect(() => service.assertSafeRelativePath('C:\\tmp\\SKILL.md')).toThrow('File path must be relative');
  });

  it('rejects operating-system metadata files in relative paths', async () => {
    const service = new SkillFileSyncService(createPinoLoggerMock() as any, {} as any, {} as any, {} as any);

    expect(() => service.assertSafeRelativePath('.DS_Store')).toThrow('Arquivos do sistema operacional não fazem parte de uma skill');
    expect(() => service.assertSafeRelativePath('rules/._api.md')).toThrow('Arquivos do sistema operacional não fazem parte de uma skill');
    expect(() => service.assertSafeRelativePath('Thumbs.db')).toThrow('Arquivos do sistema operacional não fazem parte de uma skill');
  });

  it('syncs prompt template and filesystem for a skill', async () => {
    const fsCalls: any[] = [];

    // Note: syncPromptTemplate is intentionally a deprecated no-op as part of the
    // `promptTemplate` column deprecation (see service JSDoc). The entrypoint
    // still runs it, but only the filesystem half mutates state now.
    const service = new SkillFileSyncService(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ id: 'skill-1', name: 'my-skill' }),
      } as any,
      {
        findBySkillId: async () => [
          { path: 'SKILL.md', content: 'Prompt text' },
          { path: 'manifest.json', content: '{"scripts":[]}' },
        ],
      } as any,
      {
        syncSkillToFilesystem: async (skillName: string, files: any[]) => {
          fsCalls.push({ skillName, files });
        },
      } as any,
    );

    await service.syncPromptTemplateAndFilesystem('skill-1');

    expect(fsCalls).toEqual([
      {
        skillName: 'my-skill',
        files: [
          { path: 'SKILL.md', content: 'Prompt text' },
          { path: 'manifest.json', content: '{"scripts":[]}' },
        ],
      },
    ]);
  });

  it('filters operating-system metadata during filesystem sync', async () => {
    const fsCalls: any[] = [];

    const service = new SkillFileSyncService(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ id: 'skill-1', name: 'my-skill' }),
      } as any,
      {
        findBySkillId: async () => [
          { path: 'SKILL.md', content: 'Prompt text' },
          { path: '.DS_Store', content: 'metadata' },
          { path: 'rules/._rule.md', content: 'metadata' },
        ],
      } as any,
      {
        syncSkillToFilesystem: async (skillName: string, files: any[]) => {
          fsCalls.push({ skillName, files });
        },
      } as any,
    );

    await service.syncPromptTemplateAndFilesystem('skill-1');

    expect(fsCalls[0].files).toEqual([{ path: 'SKILL.md', content: 'Prompt text' }]);
  });

  it('does not create SkillFile records for operating-system metadata during directory sync', async () => {
    const created: any[] = [];
    const updated: any[] = [];

    const service = new SkillFileSyncService(
      createPinoLoggerMock() as any,
      {} as any,
      {
        findBySkillId: async () => [],
        create: async (input: any) => {
          created.push(input);
          return input;
        },
        update: async (...input: any[]) => {
          updated.push(input);
          return input;
        },
      } as any,
      {} as any,
    );

    await service.syncFiles('skill-1', [
      { path: 'SKILL.md', content: 'Prompt text' },
      { path: '.DS_Store', content: 'metadata' },
      { path: '__MACOSX/resource', content: 'metadata' },
    ]);

    expect(created.map((entry) => entry.path)).toEqual(['SKILL.md']);
    expect(updated).toEqual([]);
  });

  it('creates the default skill files for a new skill', async () => {
    const created: any[] = [];

    const service = new SkillFileSyncService(
      createPinoLoggerMock() as any,
      {} as any,
      {
        create: async (input: any) => {
          created.push(input);
          return input;
        },
      } as any,
      {} as any,
    );

    await service.createDefaultFiles({
      id: 'skill-1',
      name: 'my-skill',
      description: 'My skill',
    } as any);

    expect(created).toHaveLength(2);
    expect(created[0]).toEqual({
      path: 'SKILL.md',
      content: '# my-skill\n\nMy skill',
      skill: { id: 'skill-1' },
    });
    expect(created[1].path).toBe('manifest.json');
  });
});
