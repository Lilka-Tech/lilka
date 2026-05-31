import { describe, expect, it, mock } from 'bun:test';
import { RemoteSkillImportService } from '@/server/lilka/skills/domain/services/remote-skill-import.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function makeService(overrides: Record<string, any> = {}) {
  const calls = {
    query: [] as string[],
    create: [] as any[],
    update: [] as any[],
    sync: [] as any[],
    delete: [] as string[],
  };
  const service = new RemoteSkillImportService(
    createPinoLoggerMock() as any,
    {
      execute: mock(async (name: string) => {
        calls.query.push(name);
        return overrides.existing ?? null;
      }),
    } as any,
    {
      execute: mock(async (input: any) => {
        calls.create.push(input);
        return [overrides.created ?? { id: 'skill-1', name: input.name, description: input.description }, null];
      }),
    } as any,
    {
      execute: mock(async (input: any) => {
        calls.update.push(input);
        return [{ id: input.id, description: input.description }, null];
      }),
    } as any,
    {
      syncFiles: mock(async (skillId: string, files: any[]) => {
        calls.sync.push({ skillId, files });
        if (overrides.syncError) throw overrides.syncError;
      }),
    } as any,
    {
      execute: mock(async (skillId: string) => {
        calls.delete.push(skillId);
        return { affected: 1 };
      }),
    } as any,
  );
  return { service, calls };
}

const validFiles = [
  { path: 'SKILL.md', content: '# Imported skill\n\nUse it.' },
  { path: 'manifest.json', content: '{"scripts":[]}' },
];

describe('RemoteSkillImportService', () => {
  it('rejects invalid manifests before creating skill records', async () => {
    const { service, calls } = makeService();

    await expect(
      service.importFiles({
        name: 'Imported skill',
        description: 'Imported description',
        files: [
          { path: 'SKILL.md', content: '# Imported skill' },
          { path: 'manifest.json', content: 'not-json' },
        ],
      }),
    ).rejects.toThrow('Invalid skill manifest.json');

    expect(calls.query).toEqual([]);
    expect(calls.create).toEqual([]);
    expect(calls.update).toEqual([]);
    expect(calls.sync).toEqual([]);
  });

  it('rejects paths outside the skill root before creating skill records', async () => {
    const { service, calls } = makeService();

    await expect(
      service.importFiles({
        name: 'Imported skill',
        description: 'Imported description',
        files: [
          { path: 'SKILL.md', content: '# Imported skill' },
          { path: '../outside.md', content: 'escape' },
        ],
      }),
    ).rejects.toThrow('File path cannot contain ".."');

    expect(calls.query).toEqual([]);
    expect(calls.create).toEqual([]);
    expect(calls.update).toEqual([]);
    expect(calls.sync).toEqual([]);
  });

  it('defers existing skill metadata updates until imported file writes succeed', async () => {
    const { service, calls } = makeService({
      existing: { id: 'skill-1', name: 'Imported skill', description: 'Old description' },
      syncError: new Error('write failed'),
    });

    await expect(
      service.importFiles({
        name: 'Imported skill',
        description: 'New description',
        files: validFiles,
      }),
    ).rejects.toThrow('write failed');

    expect(calls.create).toEqual([]);
    expect(calls.sync).toHaveLength(1);
    expect(calls.update).toEqual([]);
    expect(calls.delete).toEqual([]);
  });

  it('compensates new skill records when imported file writes fail', async () => {
    const { service, calls } = makeService({
      syncError: new Error('write failed'),
    });

    await expect(
      service.importFiles({
        name: 'Imported skill',
        description: 'Imported description',
        files: validFiles,
      }),
    ).rejects.toThrow('write failed');

    expect(calls.create).toHaveLength(1);
    expect(calls.sync).toHaveLength(1);
    expect(calls.update).toEqual([]);
    expect(calls.delete).toEqual(['skill-1']);
  });
});
