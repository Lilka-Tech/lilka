import { describe, expect, it } from 'bun:test';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillFileSyncService', () => {
  it('rejects parent directory traversal in relative paths', async () => {
    const service = new SkillFileSyncService(createPinoLoggerMock() as any, {} as any, {} as any, {} as any);

    expect(() => service.assertSafeRelativePath('../SKILL.md')).toThrow('File path cannot contain ".."');
  });

  it('syncs prompt template and filesystem for a skill', async () => {
    const repoCalls: any[] = [];
    const fsCalls: any[] = [];

    const service = new SkillFileSyncService(
      createPinoLoggerMock() as any,
      {
        findById: async () => ({ id: 'skill-1', name: 'my-skill' }),
        update: async (input: any) => {
          repoCalls.push(input);
        },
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

    expect(repoCalls).toEqual([{ id: 'skill-1', promptTemplate: 'Prompt text' }]);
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
      promptTemplate: '# prompt',
    } as any);

    expect(created).toHaveLength(2);
    expect(created[0]).toEqual({
      path: 'SKILL.md',
      content: '# prompt',
      skill: { id: 'skill-1' },
    });
    expect(created[1].path).toBe('manifest.json');
  });
});
