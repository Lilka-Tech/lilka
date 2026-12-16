import { describe, expect, it, mock } from 'bun:test';
import {
  CORE_SKILL_DEFINITIONS,
  CoreSkillsSeed,
  LILKA_HARNESS_ENGINEER_SKILL_NAME,
  RETIRED_CORE_SKILL_NAMES,
} from '@/server/lilka/skills/outbound/seed/core-skills.seed';

describe('CoreSkillsSeed', () => {
  it('seeds only Lilka Harness Engineer and removes retired system core skills on bootstrap', async () => {
    expect(CORE_SKILL_DEFINITIONS.map((item) => item.name)).toEqual([LILKA_HARNESS_ENGINEER_SKILL_NAME]);
    expect(RETIRED_CORE_SKILL_NAMES).toEqual(['Lilka Memory Expert', 'Lilka Agent & Agency Architect', 'Lilka Work Browser', 'Lilka Workspace Manager']);

    const createSkill = mock(async () => [{ id: 'core-1' }, null]);
    const deleteSkill = mock(async () => ({ affected: 1 }));
    const rawQueries: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDataSource = {
      isInitialized: true,
      getRepository: () => ({
        find: async () => [
          { id: 'retired-1', name: 'Lilka Memory Expert' },
          { id: 'retired-2', name: 'Lilka Work Browser' },
        ],
      }),
      query: async (sql: string, params: unknown[]) => {
        rawQueries.push({ sql, params });
      },
    };

    const seed = new CoreSkillsSeed(
      { info() {}, warn() {} } as never,
      { execute: createSkill } as never,
      { execute: mock(async () => [{}, null]) } as never,
      { execute: mock(async () => {}) } as never,
      { execute: mock(async () => {}) } as never,
      { execute: mock(async () => null) } as never,
      { execute: deleteSkill } as never,
      fakeDataSource as never,
    );

    await seed.runBootstrap();

    expect(createSkill).toHaveBeenCalledTimes(1);
    expect(createSkill).toHaveBeenCalledWith(
      expect.objectContaining({
        installationOrigin: 'system',
        name: LILKA_HARNESS_ENGINEER_SKILL_NAME,
      }),
    );
    expect(rawQueries).toEqual([
      { sql: 'DELETE FROM tool_call_permission WHERE skillId = ?', params: ['retired-1'] },
      { sql: 'DELETE FROM tool_call_permission WHERE skillId = ?', params: ['retired-2'] },
    ]);
    expect(deleteSkill).toHaveBeenCalledTimes(2);
    expect(deleteSkill).toHaveBeenCalledWith('retired-1');
    expect(deleteSkill).toHaveBeenCalledWith('retired-2');
  });
});
