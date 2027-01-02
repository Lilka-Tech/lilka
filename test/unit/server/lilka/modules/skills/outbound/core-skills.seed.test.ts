import { describe, expect, it, mock } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { In, IsNull } from 'typeorm';
import {
  CORE_SKILL_DEFINITIONS,
  CoreSkillsSeed,
  LILKA_HARNESS_ENGINEER_SKILL_NAME,
  LILKA_SPECIALIST_SKILL_NAMES,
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
import { serializeSkillMarkdown } from '@/server/shared/dotagents/dotagents-schemas';

const projectCopies = {
  'Lilka Harness Engineer': 'lilka-harness-engineer',
  'Lilka Line Architect': 'lilka-agent-agency-architect',
  'Lilka Work Browser': 'lilka-work-browser',
  'Lilka Memory Expert': 'lilka-memory-expert',
};

describe('CoreSkillsSeed', () => {
  it('registers one generalist guide, three on-demand specialists and five station skills without retiring any active name', () => {
    expect(REEXPORTED_PLANNER_SKILL_NAME).toBe(LILKA_STATION_PLANNER_SKILL_NAME);
    expect(REEXPORTED_IMPLEMENTER_SKILL_NAME).toBe(LILKA_STATION_IMPLEMENTER_SKILL_NAME);
    expect(REEXPORTED_VALIDATOR_SKILL_NAME).toBe(LILKA_STATION_VALIDATOR_SKILL_NAME);
    expect(REEXPORTED_QUALITY_REVIEWER_SKILL_NAME).toBe(LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME);
    expect(REEXPORTED_DEBUGGER_SKILL_NAME).toBe(LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME);
    expect(STATION_SKILL_DEFINITIONS).toHaveLength(5);
    expect(LILKA_SPECIALIST_SKILL_NAMES).toEqual(['Lilka Line Architect', 'Lilka Work Browser', 'Lilka Memory Expert']);
    expect(CORE_SKILL_DEFINITIONS.map((item) => item.name)).toEqual([
      LILKA_HARNESS_ENGINEER_SKILL_NAME,
      ...LILKA_SPECIALIST_SKILL_NAMES,
      LILKA_STATION_PLANNER_SKILL_NAME,
      LILKA_STATION_IMPLEMENTER_SKILL_NAME,
      LILKA_STATION_VALIDATOR_SKILL_NAME,
      LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
      LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
    ]);
    expect(LILKAGENT_CORE_SKILL_DEFINITIONS.map((item) => item.name)).toEqual([LILKA_HARNESS_ENGINEER_SKILL_NAME]);
    expect(RETIRED_CORE_SKILL_NAMES).toEqual(['Lilka Agent & Agency Architect', 'Lilka Workspace Manager', 'Lilka Station Spec Analyst']);
    for (const { name, description, content } of CORE_SKILL_DEFINITIONS) {
      expect(RETIRED_CORE_SKILL_NAMES).not.toContain(name);
      expect(description).toStartWith('Use when ');
      expect(content).toStartWith('# ');
      expect(content).not.toContain('lilka-workspace-manager');
    }
  });

  it('keeps the four lowercase project copies identical to native Markdown generated from the packaged seed', () => {
    const root = resolve(__dirname, '../../../../../../../.agents/skills');
    expect(Object.keys(projectCopies)).toEqual([LILKA_HARNESS_ENGINEER_SKILL_NAME, ...LILKA_SPECIALIST_SKILL_NAMES]);
    for (const [name, slug] of Object.entries(projectCopies)) {
      const { description, content } = CORE_SKILL_DEFINITIONS.find((definition) => definition.name === name)!;
      const files = readdirSync(resolve(root, slug)).filter((file) => file.toLowerCase() === 'skill.md');
      expect(files).toEqual(['skill.md']);
      const expected = serializeSkillMarkdown({ frontmatter: { name: slug, description, id: slug }, body: content });
      expect(readFileSync(resolve(root, slug, 'skill.md'), 'utf8').replaceAll('\r\n', '\n')).toBe(expected);
    }
    expect(existsSync(resolve(root, 'lilka-workspace-manager/skill.md'))).toBe(false);
  });

  it('creates missing system templates and retires only unowned global system originals', async () => {
    const createSkill = mock(async () => [{ id: 'core-1' }, null]);
    const deleteSkill = mock(async () => ({ affected: 1 }));
    const query = mock(async () => null);
    const find = mock(async ({ where }: { where: { name?: unknown } }) =>
      where.name
        ? [
            { id: 'retired-1', name: 'Lilka Workspace Manager' },
            { id: 'retired-2', name: 'Lilka Station Spec Analyst' },
          ]
        : [],
    );
    const rawQueries: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDataSource = {
      isInitialized: true,
      getRepository: () => ({ find }),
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
      { execute: query } as never,
      { execute: deleteSkill } as never,
      fakeDataSource as never,
    );

    await seed.runBootstrap();

    expect(createSkill).toHaveBeenCalledTimes(9);
    for (const definition of CORE_SKILL_DEFINITIONS) {
      expect(query).toHaveBeenCalledWith(definition.name, null, true);
      expect(createSkill).toHaveBeenCalledWith({ installationOrigin: 'system', ...definition });
    }
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          name: In([...RETIRED_CORE_SKILL_NAMES]),
          installationOrigin: 'system',
          originProjectId: IsNull(),
          clonedFromSkillId: IsNull(),
          originCapabilityId: IsNull(),
        },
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

  it('preserves personal, downloaded and plugin names, refreshes a stale system template in place and is idempotent', async () => {
    const reserved = [
      { name: ' lilka   MEMORY expert ', installationOrigin: 'local' },
      { name: 'Lilka Work Browser', installationOrigin: 'downloaded' },
      { name: LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME, installationOrigin: 'system', originCapabilityId: 'plugin' },
      { name: LILKA_STATION_VALIDATOR_SKILL_NAME, installationOrigin: 'system', clonedFromSkillId: 'original' },
    ];
    const find = mock(async () => reserved);
    const create = mock();
    const update = mock(async () => [{}, null]);
    const createFile = mock();
    const updateFile = mock();
    const architect = CORE_SKILL_DEFINITIONS.find(({ name }) => name === 'Lilka Line Architect')!;
    const previous = { id: 'old', description: 'old', files: [{ id: 'file', path: 'SKILL.md', content: 'old' }] };
    const query = mock(async (name: string) => {
      const definition = CORE_SKILL_DEFINITIONS.find((skill) => skill.name === name)!;
      if (name === architect.name) return previous;
      return { id: name, description: definition.description, files: [{ id: name, path: 'SKILL.md', content: definition.content }] };
    });
    const seed = new CoreSkillsSeed(
      { info() {}, warn() {} } as never,
      { execute: create } as never,
      { execute: update } as never,
      { execute: createFile } as never,
      { execute: updateFile } as never,
      { execute: query } as never,
      undefined,
      { isInitialized: true, getRepository: () => ({ find }) } as never,
    );
    await seed.runBootstrap();
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: { originProjectId: IsNull() } }));
    expect(query.mock.calls.map(([name]) => name)).toEqual([
      LILKA_HARNESS_ENGINEER_SKILL_NAME,
      architect.name,
      LILKA_STATION_PLANNER_SKILL_NAME,
      LILKA_STATION_IMPLEMENTER_SKILL_NAME,
      LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
    ]);
    expect(update).toHaveBeenCalledWith({ id: 'old', description: architect.description });
    expect(updateFile).toHaveBeenCalledWith({ id: 'file', content: architect.content });
    previous.description = architect.description;
    previous.files[0].content = architect.content;
    await seed.runBootstrap();
    expect(create).not.toHaveBeenCalled();
    expect(createFile).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
    expect(updateFile).toHaveBeenCalledTimes(1);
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
