import { describe, expect, it, mock } from 'bun:test';
import {
  CORE_SKILL_DEFINITIONS,
  CoreSkillsSeed,
  LILKA_HARNESS_ENGINEER_SKILL_NAME,
  LILKAGENT_CORE_SKILL_DEFINITIONS,
  LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME as REEXPORTED_DEBUGGER_SKILL_NAME,
  LILKA_STATION_IMPLEMENTER_SKILL_NAME as REEXPORTED_IMPLEMENTER_SKILL_NAME,
  LILKA_STATION_PLANNER_SKILL_NAME as REEXPORTED_PLANNER_SKILL_NAME,
  LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME as REEXPORTED_QUALITY_REVIEWER_SKILL_NAME,
  LILKA_STATION_VALIDATOR_SKILL_NAME as REEXPORTED_VALIDATOR_SKILL_NAME,
  RETIRED_CORE_SKILL_NAMES,
} from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { LILKA_HARNESS_ENGINEER_SKILL } from '@/server/lilka/skills/outbound/seed/harness-engineer.skill';
import {
  LILKA_STATION_IMPLEMENTER_SKILL_NAME,
  LILKA_STATION_PLANNER_SKILL_NAME,
  LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
  LILKA_STATION_VALIDATOR_SKILL_NAME,
  LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
  STATION_SKILL_DEFINITIONS,
} from '@/server/lilka/skills/outbound/seed/station-skills.seed';

describe('CoreSkillsSeed', () => {
  it('seeds Lilka Harness Engineer + 5 built-in station skills (attaching only Harness Engineer to lilkagent) and removes retired system core skills on bootstrap', async () => {
    expect(REEXPORTED_PLANNER_SKILL_NAME).toBe(LILKA_STATION_PLANNER_SKILL_NAME);
    expect(REEXPORTED_IMPLEMENTER_SKILL_NAME).toBe(LILKA_STATION_IMPLEMENTER_SKILL_NAME);
    expect(REEXPORTED_VALIDATOR_SKILL_NAME).toBe(LILKA_STATION_VALIDATOR_SKILL_NAME);
    expect(REEXPORTED_QUALITY_REVIEWER_SKILL_NAME).toBe(LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME);
    expect(REEXPORTED_DEBUGGER_SKILL_NAME).toBe(LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME);
    expect(STATION_SKILL_DEFINITIONS).toHaveLength(5);
    expect(CORE_SKILL_DEFINITIONS.map((item) => item.name)).toEqual([
      LILKA_HARNESS_ENGINEER_SKILL_NAME,
      LILKA_STATION_PLANNER_SKILL_NAME,
      LILKA_STATION_IMPLEMENTER_SKILL_NAME,
      LILKA_STATION_VALIDATOR_SKILL_NAME,
      LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
      LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
    ]);
    expect(LILKAGENT_CORE_SKILL_DEFINITIONS.map((item) => item.name)).toEqual([LILKA_HARNESS_ENGINEER_SKILL_NAME]);
    expect(RETIRED_CORE_SKILL_NAMES).toEqual([
      'Lilka Memory Expert',
      'Lilka Agent & Agency Architect',
      'Lilka Work Browser',
      'Lilka Workspace Manager',
      'Lilka Station Spec Analyst',
    ]);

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

    expect(createSkill).toHaveBeenCalledTimes(6);
    for (const expectedName of [
      LILKA_HARNESS_ENGINEER_SKILL_NAME,
      LILKA_STATION_PLANNER_SKILL_NAME,
      LILKA_STATION_IMPLEMENTER_SKILL_NAME,
      LILKA_STATION_VALIDATOR_SKILL_NAME,
      LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
      LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
    ]) {
      expect(createSkill).toHaveBeenCalledWith(
        expect.objectContaining({
          installationOrigin: 'system',
          name: expectedName,
        }),
      );
    }
    expect(rawQueries).toEqual([
      { sql: 'DELETE FROM tool_call_permission WHERE skillId = ?', params: ['retired-1'] },
      { sql: 'DELETE FROM tool_call_permission WHERE skillId = ?', params: ['retired-2'] },
    ]);
    expect(deleteSkill).toHaveBeenCalledTimes(2);
    expect(deleteSkill).toHaveBeenCalledWith('retired-1');
    expect(deleteSkill).toHaveBeenCalledWith('retired-2');
  });

  it('documents process decomposition, 4-station delivery-and-verify, templates, dual tool discovery, lossless create_task input, mandatory walkthrough, and capability placement', () => {
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Process Decomposition & Responsibility Separation');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('NEVER create a 1-station Line');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('progressive discovery');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('toolUseMode: "tool_names" | "progressive"');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('list_tools');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('search_tools({ names:');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('execute_tools({ code_mode: true, code })');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('create_line_workflow');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('create_task');
    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toContain('run_line');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('delivery-and-verify');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Planner');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Executor');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Validator');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('QualityReviewer');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('plan-execute-validate-review');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('execute-and-review');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('preCheck: { mode: "auto" }');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(LILKA_STATION_PLANNER_SKILL_NAME);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(LILKA_STATION_IMPLEMENTER_SKILL_NAME);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(LILKA_STATION_VALIDATOR_SKILL_NAME);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('walkthrough');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('verifications');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('isolated context');
    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toContain('reasoningEffort: 0.3');
    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toContain('temperature: 0.1');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('engineering-delivery');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('3-Task Reuse Rule');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('list_assignable_tools');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Per-agent tailoring');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Hook Packs');
  });
});
