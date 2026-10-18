import { describe, expect, it } from 'bun:test';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillFileSyncService', () => {
  it('uses bootstrap snapshot without repository reads and still checks source revocation', async () => {
    const calls: any[] = [];
    const queries: string[] = [];
    let revoked = false;
    const db = { query: async (sql: string) => {
      queries.push(sql);
      if (sql.includes("name='memory_skill_source_review'")) return [{ name: 'memory_skill_source_review' }];
      if (sql.includes("name='skill_learning_sources'")) return [];
      return revoked ? [{ skill_id: 'one' }] : [];
    } };
    const service = new SkillFileSyncService(createPinoLoggerMock() as any, {} as any, {} as any,
      { syncSkillToFilesystem: async (...args: any[]) => { calls.push(args); } } as any, db as any);
    const skill = { id: 'one', name: 'One', files: [{ path: 'SKILL.md', content: 'safe' }] } as any;
    await service.syncSnapshotToFilesystem(skill, { reuseIdentical: true });
    expect(calls).toEqual([['One', [{ path: 'SKILL.md', content: 'safe' }], { reuseIdentical: true }]]);
    expect(queries.length).toBe(3);
    revoked = true;
    await expect(service.syncSnapshotToFilesystem(skill, { reuseIdentical: true })).rejects.toThrow('requires review');
    expect(calls.length).toBe(1);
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
