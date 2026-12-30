import { describe, expect, it, mock } from 'bun:test';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/application/services/project-lilkagent.seed.service';
import { DEFAULT_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { GlobalDefaultAgentSeed, RETIRED_GLOBAL_AGENT_DIR_SLUGS } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import { OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { REASSESSMENT_TASK_PROMPT } from '@/server/lilka/memories/domain/services/reassessment-task-prompt';
import {
  buildAgencyOrchestrationOperationalBlock,
  buildProtocolNudgeUserMessage,
} from '@/server/lilka/messages/domain/services/agency-orchestration-operational';
import { buildDelegatedTaskContext } from '@/server/lilka/messages/domain/services/delegated-task-context';
import { CORE_SKILL_DEFINITIONS } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { LILKA_HARNESS_ENGINEER_SKILL } from '@/server/lilka/skills/outbound/seed/harness-engineer.skill';
import { STATION_SKILL_DEFINITIONS } from '@/server/lilka/skills/outbound/seed/station-skills.seed';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { AGENCY_RUNTIME_CAPABILITY_REGISTRY, agencyRuntimeCatalogCopy } from '@/server/lilka/tools/domain/descriptors/agency-runtime-capabilities';
import { DOTAGENTS_SCRIPT_TOOLS, DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { AGENCY_FAIL_STEP_DESCRIPTION, AGENCY_FINAL_STEP_DESCRIPTION } from '@/server/shared/constants/agency-final-step.constants';
import {
  LILKAGENT_CONVERSATION_IMPROVEMENT_HOOK_PROMPT,
  LILKAGENT_TOOL_FAILURE_HOOK_PROMPT,
  LILKAGENT_USER_IMPROVEMENT_HOOK_PROMPT,
} from '@/server/shared/constants/improvement-manager.constants';
import {
  GLOBAL_LILKAGENT_DESCRIPTION,
  GLOBAL_LILKAGENT_PROMPT,
  GLOBAL_LILKAGENT_PROMPT_VERSION,
  LILKAGENT_DESCRIPTION,
} from '@/server/shared/constants/lilkagent.constants';
import {
  MEMORY_EXTRACT_STEP_DESCRIPTION,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  MEMORY_REVIEW_STEP_DESCRIPTION,
  SELF_IMPROVEMENT_APPLY_STEP_DESCRIPTION,
  SELF_IMPROVEMENT_EVIDENCE_STEP_DESCRIPTION,
  SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION,
  SELF_IMPROVEMENT_SKILL_STEP_DESCRIPTION,
  SELF_IMPROVEMENT_WORKSPACE_STEP_DESCRIPTION,
} from '@/server/shared/constants/system-agency.constants';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';

const REPO_ROOT = resolve(__dirname, '../../../..');

/** Forbidden legacy terms in LLM-visible prompts, skills, tool slugs, and descriptions. */
const LEGACY_AGENCY_WORD_RE = /\b(agenc(?:y|ies)|ag[êe]ncias?)\b/gi;

/**
 * Explicitly documented internal wire-discriminator enums that remain part of
 * server JSON schemas/trigger contracts even though user/LLM terminology is Line.
 */
const ALLOWED_WIRE_DISCRIMINATORS = [/agency-task-complete/g, /type="agency"/g, /agency:[0-9a-f-]{36}/gi];

function stripAllowedWireDiscriminators(text: string): string {
  let sanitized = text;
  for (const pattern of ALLOWED_WIRE_DISCRIMINATORS) {
    sanitized = sanitized.replace(pattern, '');
  }
  return sanitized;
}

function findLegacyAgencyTerms(text: string): string[] {
  const sanitized = stripAllowedWireDiscriminators(text);
  return [...sanitized.matchAll(LEGACY_AGENCY_WORD_RE)].map((match) => match[0]);
}

function collectSchemaDescriptions(node: unknown, path = 'parameters'): Array<{ path: string; text: string }> {
  if (!node || typeof node !== 'object') return [];
  const results: Array<{ path: string; text: string }> = [];
  const record = node as Record<string, unknown>;
  if (typeof record.description === 'string') {
    results.push({ path: `${path}.description`, text: record.description });
  }
  if (record.properties && typeof record.properties === 'object') {
    for (const [key, value] of Object.entries(record.properties as Record<string, unknown>)) {
      results.push(...collectSchemaDescriptions(value, `${path}.${key}`));
    }
  }
  if (record.items) {
    results.push(...collectSchemaDescriptions(record.items, `${path}[]`));
  }
  for (const compositeKey of ['anyOf', 'oneOf', 'allOf'] as const) {
    if (Array.isArray(record[compositeKey])) {
      for (const [index, branch] of (record[compositeKey] as unknown[]).entries()) {
        results.push(...collectSchemaDescriptions(branch, `${path}.${compositeKey}[${index}]`));
      }
    }
  }
  return results;
}

describe('Wave 6 — LLM Line/Station terminology guardrail', () => {
  it('contains zero unintended agency/agencies wording across system prompts, orchestration blocks, skills, and README', async () => {
    const readme = await readFile(join(REPO_ROOT, 'README.md'), 'utf8');
    const featureLine = await readFile(join(REPO_ROOT, '.agents/lines/feature-delivery-line/line.md'), 'utf8');
    const securityLine = await readFile(join(REPO_ROOT, '.agents/lines/security-qa-sub-line/line.md'), 'utf8');

    const surfaces: Array<{ name: string; content: string }> = [
      { name: 'GLOBAL_LILKAGENT_PROMPT', content: GLOBAL_LILKAGENT_PROMPT },
      { name: 'GLOBAL_LILKAGENT_DESCRIPTION', content: GLOBAL_LILKAGENT_DESCRIPTION },
      { name: 'DEFAULT_SYSTEM_PROMPT', content: DEFAULT_SYSTEM_PROMPT },
      { name: 'LILKAGENT_DESCRIPTION', content: LILKAGENT_DESCRIPTION },
      ...CORE_SKILL_DEFINITIONS.flatMap((skill) => [
        { name: `skill:${skill.name}:meta`, content: `${skill.name}\n${skill.description}` },
        { name: `skill:${skill.name}:content`, content: skill.content },
      ]),
      { name: 'AGENCY_FINAL_STEP_DESCRIPTION', content: AGENCY_FINAL_STEP_DESCRIPTION },
      { name: 'AGENCY_FAIL_STEP_DESCRIPTION', content: AGENCY_FAIL_STEP_DESCRIPTION },
      {
        name: 'orchestration:handoff',
        content: buildAgencyOrchestrationOperationalBlock({
          completionMode: 'handoff',
          nextStepLabels: ['- st-2: Review'],
          protocolNudge: true,
        }),
      },
      {
        name: 'orchestration:task_terminal',
        content: buildAgencyOrchestrationOperationalBlock({
          completionMode: 'task_terminal',
          finalStepId: 'final-1',
          failStepId: 'fail-1',
          protocolNudge: true,
        }),
      },
      {
        name: 'orchestration:subagency_terminal',
        content: buildAgencyOrchestrationOperationalBlock({
          completionMode: 'subagency_terminal',
          finalStepId: 'final-1',
          protocolNudge: true,
        }),
      },
      {
        name: 'orchestration:parallel_branch',
        content: buildAgencyOrchestrationOperationalBlock({ completionMode: 'parallel_branch' }),
      },
      {
        name: 'orchestration:nudge:terminal',
        content: buildProtocolNudgeUserMessage({ completionMode: 'task_terminal', workOutput: 'done' }),
      },
      {
        name: 'orchestration:nudge:handoff',
        content: buildProtocolNudgeUserMessage({ completionMode: 'handoff', workOutput: 'done', allowedDestinations: ['st-2'] }),
      },
      {
        name: 'delegated-task-context',
        content: buildDelegatedTaskContext({
          taskId: 'task-1',
          stepId: 'station-1',
          stepName: 'Review',
          originalObjective: 'Ship feature safely',
          receivedInput: 'Diff ready',
        }),
      },
      { name: 'OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT', content: OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT },
      { name: 'REASSESSMENT_TASK_PROMPT', content: REASSESSMENT_TASK_PROMPT },
      { name: 'LILKAGENT_CONVERSATION_IMPROVEMENT_HOOK_PROMPT', content: LILKAGENT_CONVERSATION_IMPROVEMENT_HOOK_PROMPT },
      { name: 'LILKAGENT_USER_IMPROVEMENT_HOOK_PROMPT', content: LILKAGENT_USER_IMPROVEMENT_HOOK_PROMPT },
      { name: 'LILKAGENT_TOOL_FAILURE_HOOK_PROMPT', content: LILKAGENT_TOOL_FAILURE_HOOK_PROMPT },
      { name: 'MEMORY_REVIEW_STEP_DESCRIPTION', content: MEMORY_REVIEW_STEP_DESCRIPTION },
      { name: 'MEMORY_EXTRACT_STEP_DESCRIPTION', content: MEMORY_EXTRACT_STEP_DESCRIPTION },
      { name: 'MEMORY_NOTIFICATION_STEP_DESCRIPTION', content: MEMORY_NOTIFICATION_STEP_DESCRIPTION },
      { name: 'SELF_IMPROVEMENT_EVIDENCE_STEP_DESCRIPTION', content: SELF_IMPROVEMENT_EVIDENCE_STEP_DESCRIPTION },
      { name: 'SELF_IMPROVEMENT_WORKSPACE_STEP_DESCRIPTION', content: SELF_IMPROVEMENT_WORKSPACE_STEP_DESCRIPTION },
      { name: 'SELF_IMPROVEMENT_SKILL_STEP_DESCRIPTION', content: SELF_IMPROVEMENT_SKILL_STEP_DESCRIPTION },
      { name: 'SELF_IMPROVEMENT_APPLY_STEP_DESCRIPTION', content: SELF_IMPROVEMENT_APPLY_STEP_DESCRIPTION },
      { name: 'SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION', content: SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION },
      { name: 'README.md', content: readme },
      { name: '.agents/lines/feature-delivery-line/line.md', content: featureLine },
      { name: '.agents/lines/security-qa-sub-line/line.md', content: securityLine },
    ];

    expect(STATION_SKILL_DEFINITIONS).toHaveLength(5);

    const violations: string[] = [];
    for (const surface of surfaces) {
      const hits = findLegacyAgencyTerms(surface.content);
      if (hits.length > 0) {
        violations.push(`${surface.name}: [${hits.join(', ')}]`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('contains zero unintended agency/agencies wording in DOTAGENTS_SCRIPT_TOOLS slugs, descriptions, and parameter docs', () => {
    const violations: string[] = [];
    for (const tool of DOTAGENTS_SCRIPT_TOOLS) {
      const slugHits = findLegacyAgencyTerms(tool.slug.replaceAll('_', ' '));
      if (slugHits.length > 0) {
        violations.push(`${tool.packSlug}/${tool.slug} (slug): [${slugHits.join(', ')}]`);
      }
      const def = tool.definition as { description?: unknown; parameters?: unknown };
      if (typeof def.description === 'string') {
        const descHits = findLegacyAgencyTerms(def.description);
        if (descHits.length > 0) {
          violations.push(`${tool.packSlug}/${tool.slug} (description): [${descHits.join(', ')}]`);
        }
      }
      for (const entry of collectSchemaDescriptions(def.parameters)) {
        const paramHits = findLegacyAgencyTerms(entry.text);
        if (paramHits.length > 0) {
          violations.push(`${tool.packSlug}/${tool.slug} (${entry.path}): [${paramHits.join(', ')}]`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('contains zero unintended agency/agencies wording in agency-runtime-capabilities descriptions and catalog copy', () => {
    const violations: string[] = [];
    for (const capability of AGENCY_RUNTIME_CAPABILITY_REGISTRY) {
      for (const [label, text] of [
        ['name', capability.name.replaceAll('_', ' ')],
        ['description', capability.description],
        ['effectiveWhen', agencyRuntimeCatalogCopy(capability).effectiveWhen],
        ['reason', agencyRuntimeCatalogCopy(capability).reason],
      ] as const) {
        const hits = findLegacyAgencyTerms(text);
        if (hits.length > 0) {
          violations.push(`${capability.name} (${label}): [${hits.join(', ')}]`);
        }
      }
      for (const entry of collectSchemaDescriptions(capability.parametersSchema)) {
        const hits = findLegacyAgencyTerms(entry.text);
        if (hits.length > 0) {
          violations.push(`${capability.name} (${entry.path}): [${hits.join(', ')}]`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps seeded skills aligned with memory scopes and the current station tool catalog', () => {
    const skills = CORE_SKILL_DEFINITIONS.map(({ content }) => content).join('\n');
    expect(DOTAGENTS_LAYOUT.memoryDir).toBe('memories');
    expect(skills).not.toContain('.agents/memory/');
    const memory = CORE_SKILL_DEFINITIONS.find(({ name }) => name === 'Lilka Memory Expert')?.content;
    expect(memory).toContain('scopeType: "user"');
    expect(memory).toContain('"project"');
    expect(memory).toContain('memory_read');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('list_stations');
    const architect = CORE_SKILL_DEFINITIONS.find(({ name }) => name === 'Lilka Line Architect')?.content;
    expect(architect).toContain('create_station');
    expect(architect).toContain('update_station');
    expect(DOTAGENTS_SCRIPT_TOOLS.map(({ slug }) => slug)).toContain('set_station_sub_line');
    expect(skills).not.toMatch(/\b(?:list_steps|create_step|update_step|set_step_sub_agency)\b/);
  });
});

describe('Wave 6 — Prompt/Seed upgrade & station alias compatibility', () => {
  it('keeps workflow selection, authorization and lossless handoff distinct in both managed versions', () => {
    expect(DEFAULT_SYSTEM_PROMPT_VERSION).toBe('2026-12-29.project-assistant.v17');
    expect(GLOBAL_LILKAGENT_PROMPT_VERSION).toBe('2026-12-29.global-companion.v11');
    for (const prompt of [DEFAULT_SYSTEM_PROMPT, GLOBAL_LILKAGENT_PROMPT]) {
      expect(prompt).toContain('Never create, change or run a Line unless asked');
      expect(prompt).toMatch(/process and responsibilities[\s\S]+without a chosen workflow, strongly prefer[\s\S]+Only for authorized runs: .*create_task/);
      expect(prompt).toContain('complete request verbatim');
      expect(prompt).toContain('`walkthrough`, `artifacts` and `verifications`');
    }
  });

  it('GlobalDefaultAgentSeed upgrades legacy v6 prompt, cleans retired global agent dirs, and cleans stale AGENT.md skill allowlists', async () => {
    const tempHome = await mkdtemp(join(tmpdir(), 'lilka-wave6-global-seed-'));
    const previousHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = tempHome;

    try {
      for (const slug of RETIRED_GLOBAL_AGENT_DIR_SLUGS) {
        const dir = join(tempHome, 'agents', slug);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, 'AGENT.md'), `---\nschema: 1\nname: ${slug}\n---\nold\n`, 'utf8');
      }

      const legacyV6Prompt = [
        'You are lilkagent, the primary assistant for this Lilka project.',
        '- **Lilka Workspace Manager**: configure agencies.',
        '- **Lilka Agent & Agency Architect**: workflow design.',
        '2026-10-17.project-assistant.v6',
      ].join('\n');

      const lilkagentDir = join(tempHome, 'agents', 'lilkagent');
      await mkdir(lilkagentDir, { recursive: true });
      await writeFile(
        join(lilkagentDir, 'AGENT.md'),
        [
          '---',
          'schema: 1',
          'name: lilkagent',
          `description: "${LILKAGENT_DESCRIPTION}"`,
          'capabilities:',
          '  tools:',
          '    allow:',
          '      - file_read',
          '      - set_step_sub_agency',
          '  skills:',
          '    allow:',
          '      - lilka-harness-engineer-2',
          '      - lilka-agent-agency-architect-2',
          '      - lilka-workspace-manager-2',
          '      - my-custom-skill',
          'hook_pack: default-safety',
          '---',
          '',
          legacyV6Prompt,
          '',
        ].join('\n'),
        'utf8',
      );

      const updateAgent = mock(async () => ({}));
      const seed = new GlobalDefaultAgentSeed(
        {
          execute: async () => [
            {
              id: 'global-lilkagent',
              name: 'lilkagent',
              scopeProjectId: null,
              description: LILKAGENT_DESCRIPTION,
              systemPrompt: legacyV6Prompt,
            },
          ],
        } as never,
        { execute: mock(async () => ({})) } as never,
        undefined,
        { execute: updateAgent } as never,
      );

      await seed.runBootstrap();

      expect(updateAgent).toHaveBeenCalledWith(
        'global-lilkagent',
        expect.objectContaining({
          description: GLOBAL_LILKAGENT_DESCRIPTION,
          systemPrompt: GLOBAL_LILKAGENT_PROMPT,
          injectSkillMarkdown: true,
        }),
        { nativeIdentityMigration: true },
      );

      for (const slug of RETIRED_GLOBAL_AGENT_DIR_SLUGS) {
        const exists = await access(join(tempHome, 'agents', slug))
          .then(() => true)
          .catch(() => false);
        expect(exists).toBe(false);
      }

      const refreshedAgentMd = await readFile(join(lilkagentDir, 'AGENT.md'), 'utf8');
      expect(refreshedAgentMd).toContain(GLOBAL_LILKAGENT_PROMPT);
      expect(refreshedAgentMd).toContain('lilka-harness-engineer');
      expect(refreshedAgentMd).toContain('my-custom-skill');
      expect(refreshedAgentMd).toContain('file_read');
      expect(refreshedAgentMd).not.toContain('lilka-agent-agency-architect-2');
      expect(refreshedAgentMd).not.toContain('lilka-workspace-manager-2');
      expect(refreshedAgentMd).not.toContain('set_step_sub_agency');
      expect(refreshedAgentMd).not.toContain('2026-10-17.project-assistant.v6');
    } finally {
      if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousHome;
      await rm(tempHome, { recursive: true, force: true });
    }
  });

  it('ProjectLilkagentSeedService upgrades the legacy v6 managed prompt while preserving custom prompts', async () => {
    const database = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      const legacyV6 = `You are lilkagent, the primary assistant for this Lilka project.\n\n2026-10-17.project-assistant.v6`;
      const runWithPrompt = async (prompt: string) => {
        const agent = { id: 'agent-1', name: 'lilkagent', systemPrompt: prompt };
        const update = mock(async (_id: string, patch: Record<string, unknown>) => {
          Object.assign(agent, patch);
          return agent;
        });
        const service = new ProjectLilkagentSeedService(
          { info() {} } as never,
          { execute: async () => [agent] } as never,
          { execute: mock(async () => agent) } as never,
          { execute: update } as never,
          {
            execute: async (name: string, scope?: string | null) =>
              scope ? null : { id: name, name, installationOrigin: 'system', originProjectId: null, originCapabilityId: null },
          } as never,
          { execute: mock(async () => ({})) } as never,
          database,
          undefined,
          { findOne: async () => ({ id: 'perm-1' }), delete: async () => undefined } as never,
        );
        await service.ensureForProject('project-1');
        return { agent, update };
      };

      const upgraded = await runWithPrompt(legacyV6);
      expect(upgraded.update).toHaveBeenCalledTimes(1);
      expect(upgraded.agent.systemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);

      const custom = await runWithPrompt('My completely custom project assistant prompt.');
      expect(custom.update).not.toHaveBeenCalled();
      expect(custom.agent.systemPrompt).toBe('My completely custom project assistant prompt.');

      const editedNative = await runWithPrompt(`${DEFAULT_SYSTEM_PROMPT}\nCustom project suffix`);
      expect(editedNative.update).not.toHaveBeenCalled();
    } finally {
      await database.destroy();
    }
  });

  it('DotAgentsScriptToolsSeed bumps to v3 and retires orphaned workspace/*_line and harness-control/*_step files', async () => {
    const tempHome = await mkdtemp(join(tmpdir(), 'lilka-wave6-tools-seed-'));
    const previousHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = tempHome;

    try {
      const toolsRoot = join(tempHome, 'tools');
      await mkdir(join(toolsRoot, 'workspace'), { recursive: true });
      await mkdir(join(toolsRoot, 'harness-control'), { recursive: true });

      const retiredWorkspaceLines = ['list_lines', 'get_line', 'create_line', 'update_line', 'delete_line'];
      const retiredHarnessSteps = [
        'list_steps',
        'create_step',
        'create_parallel_step',
        'add_parallel_step',
        'set_step_sub_agency',
        'update_step',
        'delete_step',
      ];
      for (const slug of retiredWorkspaceLines) {
        await writeFile(join(toolsRoot, 'workspace', `${slug}.ts`), '// @lilka-seed-version: 2\nexport default defineTool({});\n', 'utf8');
      }
      for (const slug of retiredHarnessSteps) {
        await writeFile(join(toolsRoot, 'harness-control', `${slug}.ts`), '// @lilka-seed-version: 2\nexport default defineTool({});\n', 'utf8');
      }
      // Seed an outdated v2 tool file to confirm v3 flushes it
      await writeFile(
        join(toolsRoot, 'harness-control', 'list_agents.ts'),
        '// @lilka-seed-version: 2\nexport default defineTool({ description: "stale agency steps" });\n',
        'utf8',
      );

      const deleted: Array<{ packSlug: string; slug: string }> = [];
      const saved = new Map<string, string>();
      const filesStub = {
        deleteTool: async ({ packSlug, slug }: { packSlug: string; slug: string }) => {
          deleted.push({ packSlug, slug });
          await rm(join(toolsRoot, packSlug, `${slug}.ts`), { force: true });
        },
        saveToolSource: async ({ packSlug, slug, source }: { packSlug: string; slug: string; source: string }) => {
          saved.set(`${packSlug}/${slug}`, source);
          await mkdir(join(toolsRoot, packSlug), { recursive: true });
          await writeFile(join(toolsRoot, packSlug, `${slug}.ts`), source, 'utf8');
        },
        savePackSource: async ({ slug, source }: { slug: string; source: string }) => {
          await mkdir(join(toolsRoot, slug), { recursive: true });
          await writeFile(join(toolsRoot, slug, 'index.ts'), source, 'utf8');
        },
      };

      await new DotAgentsScriptToolsSeed(filesStub as never).runBootstrap();

      for (const slug of retiredWorkspaceLines) {
        expect(deleted).toContainEqual({ packSlug: 'workspace', slug });
      }
      for (const slug of retiredHarnessSteps) {
        expect(deleted).toContainEqual({ packSlug: 'harness-control', slug });
      }

      const listAgentsSource = saved.get('harness-control/list_agents') ?? '';
      expect(listAgentsSource).toContain('// @lilka-seed-version: 6');
      expect(listAgentsSource).toContain('line stations');
      expect(listAgentsSource).not.toContain('agency steps');

      for (const stationSlug of ['list_stations', 'set_station_sub_line', 'delete_station']) {
        expect(saved.get(`harness-control/${stationSlug}`)).toContain('// @lilka-seed-version: 3');
      }
      for (const stationSlug of ['create_station', 'create_parallel_station', 'add_parallel_station', 'update_station']) {
        const source = saved.get(`harness-control/${stationSlug}`);
        expect(source).toContain('// @lilka-seed-version: 4');
        expect(source).toContain('skillNames');
      }
    } finally {
      if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousHome;
      await rm(tempHome, { recursive: true, force: true });
    }
  });

  it('DotAgentsCapabilityService accepts both new station aliases (lineId/subLineId/stationId) and legacy step keys', async () => {
    const lineId = '11111111-1111-4111-8111-111111111111';
    const subLineId = '22222222-2222-4222-8222-222222222222';
    const stationId = '33333333-3333-4333-8333-333333333333';
    const nextStationId = '44444444-4444-4444-8444-444444444444';
    const projectId = '55555555-5555-4555-8555-555555555555';

    const createPayloads: unknown[] = [];
    const updatePayloads: unknown[] = [];
    const lineUpdatePayloads: unknown[] = [];

    const capabilities = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
      queryAgency: { execute: async (id: string) => ({ id, projectId, name: 'Demo Line' }) },
      queryStep: { execute: async (id: string) => ({ id, agencyId: lineId, name: 'Station 1', agency: { id: lineId, projectId } }) },
      queryStepsByAgency: { execute: async (id: string) => [{ id: stationId, agencyId: id, name: 'Station 1' }] },
      createStep: {
        execute: async (payload: unknown) => {
          createPayloads.push(payload);
          return { id: stationId, name: (payload as { name: string }).name };
        },
      },
      updateStep: {
        execute: async (payload: unknown) => {
          updatePayloads.push(payload);
          return { id: (payload as { id: string }).id, name: 'Updated' };
        },
      },
      updateAgency: {
        execute: async (_id: string, changes: unknown) => {
          lineUpdatePayloads.push(changes);
          return { id: lineId, name: 'Demo Line' };
        },
      },
      workspaceMappers: { mapStepSummary: (step: unknown) => step },
    }) as DotAgentsCapabilityService;

    const stepsApi = capabilities.build(['steps']).steps as {
      execute: (name: string, input: Record<string, unknown>, projectId: string | null) => Promise<unknown>;
    };
    const agenciesApi = capabilities.build(['agencies']).agencies as {
      update: (projectId: string, input: Record<string, unknown>) => Promise<unknown>;
    };

    const listed = (await stepsApi.execute('list_stations', { lineId }, projectId)) as Array<{ id: string }>;
    expect(listed).toHaveLength(1);

    await stepsApi.execute(
      'create_station',
      { lineId, name: 'Review', stationKind: 'quality_gate', subLineId, allowedNextStationIds: [nextStationId] },
      projectId,
    );
    expect(createPayloads[0]).toEqual({
      agencyId: lineId,
      name: 'Review',
      stepKind: 'quality_gate',
      subAgencyId: subLineId,
      allowedNextStepIds: [nextStationId],
    });

    await stepsApi.execute('set_station_sub_line', { stationId, subLineId }, projectId);
    expect(updatePayloads[0]).toEqual({ id: stationId, subAgencyId: subLineId });

    await stepsApi.execute('update_station', { id: stationId, subLineId: null, allowedNextStationIds: [nextStationId] }, projectId);
    expect(updatePayloads[1]).toEqual({ id: stationId, subAgencyId: null, allowedNextStepIds: [nextStationId] });

    // Legacy slug + legacy parameter names remain compatible
    await stepsApi.execute('set_step_sub_agency', { stepId: stationId, subAgencyId: subLineId }, projectId);
    expect(updatePayloads[2]).toEqual({ id: stationId, subAgencyId: subLineId });

    // update_line accepts entryStationId alias
    await agenciesApi.update(projectId, { id: lineId, entryStationId: stationId });
    expect(lineUpdatePayloads[0]).toEqual({ entryStepId: stationId });
  });
});
