import { describe, expect, it } from 'bun:test';
import { SkillsRegistry } from '@/server/lilka/skills/outbound/adapters/skill.registry';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillsRegistry', () => {
  it('reuses loaded packages, bounds work and waits for every package even after a failure', async () => {
    const skills = Array.from({ length: 21 }, (_, i) => ({ id: `skill-${i}`, files: [{ path: 'SKILL.md', content: `${i}` }] }));
    let active = 0;
    let peak = 0;
    const seen: string[] = [];
    const registry = new SkillsRegistry(
      createPinoLoggerMock() as any,
      { execute: async () => [skills, null] } as any,
      {} as any,
      {
        syncSnapshotToFilesystem: async (skill: any, options: any) => {
          expect(options).toEqual({ reuseIdentical: true });
          expect(skills).toContain(skill);
          active++;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 1));
          seen.push(skill.id);
          active--;
          if (skill.id === 'skill-0') throw new Error('unavailable');
        },
        syncToFilesystem: () => {
          throw new Error('unexpected snapshot reload');
        },
      } as any,
    );
    await registry.runBootstrap();
    expect(seen.length).toBe(21);
    expect(new Set(seen).size).toBe(21);
    expect(peak).toBe(8);
    expect(active).toBe(0);
  });

  it('reloads a migrated package whose initial snapshot had no files', async () => {
    const created: string[] = [];
    const synced: any[] = [];
    const registry = new SkillsRegistry(
      createPinoLoggerMock() as any,
      { execute: async () => [[{ id: 'legacy', name: 'Legacy', files: [], promptTemplate: 'old' }], null] } as any,
      {
        execute: async (input: any) => {
          created.push(input.path);
        },
      } as any,
      {
        syncToFilesystem: async (...args: any[]) => {
          synced.push(args);
        },
      } as any,
    );
    await registry.runBootstrap();
    expect(created).toEqual(['SKILL.md', 'manifest.json']);
    expect(synced).toEqual([['legacy', { reuseIdentical: true }]]);
  });
});
