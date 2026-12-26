import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import {
  CORE_SKILL_DEFINITIONS,
  LILKA_HARNESS_ENGINEER_SKILL_NAME,
  LILKAGENT_CORE_SKILL_DEFINITIONS,
} from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { LILKA_HARNESS_ENGINEER_SKILL } from '@/server/lilka/skills/outbound/seed/harness-engineer.skill';
import {
  LILKA_STATION_IMPLEMENTER_SKILL,
  LILKA_STATION_IMPLEMENTER_SKILL_NAME,
  LILKA_STATION_PLANNER_SKILL,
  LILKA_STATION_PLANNER_SKILL_NAME,
  LILKA_STATION_QUALITY_REVIEWER_SKILL,
  LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
  LILKA_STATION_VALIDATOR_SKILL,
  LILKA_STATION_VALIDATOR_SKILL_NAME,
  LILKA_SYSTEMATIC_DEBUGGER_SKILL,
  LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
  STATION_SKILL_DEFINITIONS,
} from '@/server/lilka/skills/outbound/seed/station-skills.seed';
import { AGENCY_RUNTIME_CAPABILITY_REGISTRY } from '@/server/lilka/tools/domain/descriptors/agency-runtime-capabilities';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { EXECUTE_TOOLS_SCHEMA, InstructionTools, MetaDiscoveryTools, PROGRESSIVE_TOOL_INSTRUCTIONS_NAME } from '@/server/lilka/tools/outbound/tools/runtime';
import { AstGrepToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/code.tools';
import { GLOBAL_LILKAGENT_PROMPT, GLOBAL_LILKAGENT_PROMPT_VERSION } from '@/server/shared/constants/lilkagent.constants';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { isSubagentToolAvailable } from '@/server/shared/types/message-generation.type';

const REPO_ROOT = resolve(__dirname, '../../../../../..');

const RETIRED_SLUGS_AND_PARAMS = [
  'list_providers',
  'list_agencies',
  'list_steps',
  'create_agency',
  'create_step',
  'update_step',
  'update_agency',
  'subAgencyId',
  'allowedNextStepIds',
  'stepKind',
  'entryStepId',
  'execute_tool',
  'run_line',
] as const;

const REMOVED_CONCEPT_PATTERNS = [/\bsandbox/i, /isolated temporary directory/i, /\bhybrid\b/i, /direct tool delivery/i, /lilka-base/i, /lilka-line/i] as const;

function buildAllRegisteredTools(): Map<string, { name: string; group: string }> {
  const catalog = new Map<string, { name: string; group: string }>();
  for (const seed of DOTAGENTS_SCRIPT_TOOLS) {
    const group = typeof seed.definition.pack === 'string' ? seed.definition.pack : seed.packSlug;
    catalog.set(seed.slug, { name: seed.slug, group });
  }
  const codeTools = new CodeToolsProvider({ validatePath: async (p: string) => p, validateWritablePath: async (p: string) => p } as any).build();
  const astTools = new AstGrepToolsProvider({ validatePath: async (p: string) => p, validateWritablePath: async (p: string) => p } as any).build();
  for (const [name, def] of Object.entries({ ...codeTools, ...astTools, ...MetaDiscoveryTools })) {
    catalog.set(name, { name, group: def.group });
  }
  for (const capability of AGENCY_RUNTIME_CAPABILITY_REGISTRY) {
    catalog.set(capability.name, { name: capability.name, group: 'agency-runtime' });
  }
  return catalog;
}

async function computeProjectLilkagentPermittedTools(catalog: Map<string, { name: string; group: string }>): Promise<Set<string>> {
  const granted = new Set<string>(['list_tools', 'search_tools', 'execute_tools']);
  const toolRows = [...catalog.values()].map((item) => ({ id: item.name, name: item.name, group: item.group }));
  const seed = new WorkspaceToolsPermissionsSeed(
    { execute: async () => [{ id: 'proj-lilkagent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'proj-1' }] } as never,
    { find: async () => [], findOne: async () => null, delete: async () => undefined } as never,
    {
      execute: async (input: { toolId: string }) => {
        granted.add(input.toolId);
        return input;
      },
    } as never,
    { execute: async () => toolRows } as never,
    { values: () => toolRows } as never,
    { find: async () => [{ id: 'proj-1', localFolderPath: '/tmp/local-project', gitOrigins: [] }] } as never,
  );
  await seed.seedPermissions('proj-lilkagent');
  return granted;
}

/** Extracts snake_case tool-like identifiers inside inline code spans (excluding non-tool identifiers like `quality_gate`, `changes_required`). */
function extractReferencedToolSlugs(markdown: string, knownToolNames: Set<string>): string[] {
  const matches = new Set<string>();
  const codeSpanRe = /`([^`]+)`/g;
  const identRe = /\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/g;
  for (const span of markdown.matchAll(codeSpanRe)) {
    for (const ident of span[1].matchAll(identRe)) {
      const candidate = ident[1];
      if (knownToolNames.has(candidate)) {
        matches.add(candidate);
      }
    }
  }
  return [...matches].sort();
}

describe('Track 4 — Prompt, Skill, Catalog, and Permission Alignment Invariants', () => {
  const harnessSkillMd = readFileSync(resolve(REPO_ROOT, '.agents/skills/lilka-harness-engineer/SKILL.md'), 'utf8');
  const architectSkillMd = readFileSync(resolve(REPO_ROOT, '.agents/skills/lilka-agent-agency-architect/SKILL.md'), 'utf8');

  it('contains zero retired slugs/params or removed concepts across prompts and skills', () => {
    const documents = [
      { name: 'GLOBAL_LILKAGENT_PROMPT', text: GLOBAL_LILKAGENT_PROMPT },
      { name: 'DEFAULT_SYSTEM_PROMPT', text: DEFAULT_SYSTEM_PROMPT },
      { name: 'LILKA_HARNESS_ENGINEER_SKILL', text: LILKA_HARNESS_ENGINEER_SKILL },
      { name: 'LILKA_STATION_PLANNER_SKILL', text: LILKA_STATION_PLANNER_SKILL },
      { name: 'LILKA_STATION_IMPLEMENTER_SKILL', text: LILKA_STATION_IMPLEMENTER_SKILL },
      { name: 'LILKA_STATION_VALIDATOR_SKILL', text: LILKA_STATION_VALIDATOR_SKILL },
      { name: 'LILKA_STATION_QUALITY_REVIEWER_SKILL', text: LILKA_STATION_QUALITY_REVIEWER_SKILL },
      { name: 'LILKA_SYSTEMATIC_DEBUGGER_SKILL', text: LILKA_SYSTEMATIC_DEBUGGER_SKILL },
      { name: 'PROGRESSIVE_TOOL_INSTRUCTIONS', text: InstructionTools[PROGRESSIVE_TOOL_INSTRUCTIONS_NAME].description },
      { name: '.agents/skills/lilka-harness-engineer/SKILL.md', text: harnessSkillMd },
      { name: '.agents/skills/lilka-agent-agency-architect/SKILL.md', text: architectSkillMd },
    ];

    const violations: string[] = [];
    for (const doc of documents) {
      for (const retired of RETIRED_SLUGS_AND_PARAMS) {
        const pattern = new RegExp(`\\b${retired}\\b`);
        if (pattern.test(doc.text)) {
          violations.push(`${doc.name} still references retired symbol "${retired}"`);
        }
      }
      for (const removedPattern of REMOVED_CONCEPT_PATTERNS) {
        if (removedPattern.test(doc.text)) {
          violations.push(`${doc.name} mentions removed concept matching ${removedPattern}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps DEFAULT_SYSTEM_PROMPT (v16), GLOBAL_LILKAGENT_PROMPT (v10), and LILKA_HARNESS_ENGINEER_SKILL lean, Line-first, and aligned with top-level tools', () => {
    expect(DEFAULT_SYSTEM_PROMPT_VERSION).toBe('2026-12-25.project-assistant.v16');
    expect(GLOBAL_LILKAGENT_PROMPT_VERSION).toBe('2026-12-25.global-companion.v10');
    expect(DEFAULT_SYSTEM_PROMPT.length).toBeGreaterThanOrEqual(1_800);
    expect(DEFAULT_SYSTEM_PROMPT.length).toBeLessThanOrEqual(2_500);
    expect(GLOBAL_LILKAGENT_PROMPT.length).toBeLessThanOrEqual(2_500);
    expect(LILKA_HARNESS_ENGINEER_SKILL.length).toBeGreaterThanOrEqual(4_000);
    expect(LILKA_HARNESS_ENGINEER_SKILL.length).toBeLessThanOrEqual(5_800);
    expect(DEFAULT_SYSTEM_PROMPT).toContain('execute_tools({ name: "list_lines", args: {} })');
    expect(GLOBAL_LILKAGENT_PROMPT).toContain('execute_tools({ name: "list_lines", args: {} })');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('execute_tools({ name: "list_lines", args: {} })');
    expect(DEFAULT_SYSTEM_PROMPT).not.toContain('run a concise `git_status`');

    // Raw version string must not leak into prompt body; HTML comment matches GLOBAL_LILKAGENT_PROMPT.
    expect(DEFAULT_SYSTEM_PROMPT.startsWith(`<!-- lilkagent-project-prompt:${DEFAULT_SYSTEM_PROMPT_VERSION} -->`)).toBe(true);
    expect(DEFAULT_SYSTEM_PROMPT.endsWith(DEFAULT_SYSTEM_PROMPT_VERSION)).toBe(false);

    // Line-First mandate must appear before Top-Level Tools in both prompt and skill.
    expect(DEFAULT_SYSTEM_PROMPT.indexOf('Line-First')).toBeGreaterThan(-1);
    expect(DEFAULT_SYSTEM_PROMPT.indexOf('Line-First')).toBeLessThan(DEFAULT_SYSTEM_PROMPT.indexOf('Top-Level Tools'));
    expect(LILKA_HARNESS_ENGINEER_SKILL.indexOf('Line-First')).toBeGreaterThan(-1);
    expect(LILKA_HARNESS_ENGINEER_SKILL.indexOf('Line-First')).toBeLessThan(LILKA_HARNESS_ENGINEER_SKILL.indexOf('Top-Level Discovery'));

    for (const doc of [DEFAULT_SYSTEM_PROMPT, GLOBAL_LILKAGENT_PROMPT, LILKA_HARNESS_ENGINEER_SKILL, harnessSkillMd]) {
      expect(doc).toContain('list_tools');
      expect(doc).toContain('search_tools');
      expect(doc).toContain('execute_tools');
      expect(doc).toContain('code_mode: true');
      expect(doc).toContain('format: "typescript"');
      expect(doc).not.toContain('include_schema: true');
      expect(doc).toContain('create_line_workflow');
      expect(doc).toContain('create_task');
      expect(doc).not.toContain('run_line');
      expect(doc).toContain('engineering-delivery');
      expect(doc).toContain('bugfix-and-verify');
      expect(doc).toContain('DagWorkflowLine');
      expect(doc).toContain('execute_tools({ name: "create_task", args: { lineId, title, input } })');
    }

    // Skill documents Lines 2.0 structured handoffs, preCheck, fail-closed gates, built-in station skills, and read-only reviewer without write shell.
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('observations');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('artifacts');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('verification');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('preCheck');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('onMaxRetriesExceeded');
    for (const stationSkillName of [
      LILKA_STATION_PLANNER_SKILL_NAME,
      LILKA_STATION_IMPLEMENTER_SKILL_NAME,
      LILKA_STATION_VALIDATOR_SKILL_NAME,
      LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
      LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
    ]) {
      expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(stationSkillName);
      expect(harnessSkillMd).toContain(stationSkillName);
    }

    // Station skills are registered in CORE_SKILL_DEFINITIONS (system-seeded), excluded from lilkagent's Step-1 core list, and stay ultra-lean & domain-agnostic.
    expect(LILKAGENT_CORE_SKILL_DEFINITIONS.map((item) => item.name)).toEqual([LILKA_HARNESS_ENGINEER_SKILL_NAME]);
    expect(CORE_SKILL_DEFINITIONS.map((item) => item.name)).toEqual([
      LILKA_HARNESS_ENGINEER_SKILL_NAME,
      LILKA_STATION_PLANNER_SKILL_NAME,
      LILKA_STATION_IMPLEMENTER_SKILL_NAME,
      LILKA_STATION_VALIDATOR_SKILL_NAME,
      LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
      LILKA_SYSTEMATIC_DEBUGGER_SKILL_NAME,
    ]);
    for (const def of STATION_SKILL_DEFINITIONS) {
      expect(def.content.length).toBeGreaterThanOrEqual(1_100);
      expect(def.content.length).toBeLessThanOrEqual(2_100);
      expect(def.content.trim().split('\n').length).toBeLessThanOrEqual(32);
      expect(def.content.toLowerCase()).not.toMatch(/swe-bench|terminal-bench|harbor|benchmark|leaderboard|pass@1/);
    }

    // EXECUTE_TOOLS_SCHEMA omits redundant arguments/parameters aliases (runtime normalizes them silently).
    expect(EXECUTE_TOOLS_SCHEMA.properties).not.toHaveProperty('arguments');
    expect(EXECUTE_TOOLS_SCHEMA.properties).not.toHaveProperty('parameters');

    const progressiveToolInstructions = InstructionTools[PROGRESSIVE_TOOL_INSTRUCTIONS_NAME].description;
    expect(progressiveToolInstructions).toContain('execute_tools({ name: "file_write", args: { path, content } })');
    expect(progressiveToolInstructions).toContain('backticks');

    expect(GLOBAL_LILKAGENT_PROMPT).toContain('~/.agents/lines/');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('~/.agents/lines/');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('./.agents/lines/');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('list_assignable_tools');
  });

  it('aligns DEFAULT_SYSTEM_PROMPT tool references with actual local project lilkagent depth-0 permissions', async () => {
    const catalog = buildAllRegisteredTools();
    const knownToolNames = new Set(catalog.keys());
    const permitted = await computeProjectLilkagentPermittedTools(catalog);

    // Core code tools recommended by the prompt must be permitted to local project lilkagent.
    for (const requiredCodeTool of ['ast_edit', 'file_edit_range', 'grep_search', 'file_replace_text', 'file_write', 'file_list', 'git_status']) {
      expect(permitted.has(requiredCodeTool)).toBe(true);
    }

    // Remote git_workspace tools, retired tools, noisy wrappers, and global admin noise must NOT be granted to local project lilkagent.
    for (const disallowedTool of [
      'read_file',
      'write_file',
      'edit_file',
      'use_branch',
      'execute',
      'cloud_admin',
      'create_project',
      'list_hooks',
      'shell_ls',
      'shell_print_work_directory',
      'shell_head',
      'shell_tail',
      'shell_wc',
      'shell_which',
      'file_rename',
      'file_line_count',
      'dir_list',
      'file_search',
      'rtk_filter_text',
      'process_conversation',
      'json_parse',
      'manage_user_hooks',
      'rename_current_conversation',
      'class_diagram',
    ]) {
      expect(permitted.has(disallowedTool)).toBe(false);
    }

    // Root prompt must not recommend unavailable depth-0 / non-selectable tools.
    expect(DEFAULT_SYSTEM_PROMPT).not.toMatch(/\bawait_process\b/);
    expect(DEFAULT_SYSTEM_PROMPT).not.toMatch(/\bcheck_process\b/);
    expect(DEFAULT_SYSTEM_PROMPT).not.toMatch(/\bspawn_subagent\b(?!_team)/);

    const referencedInRootPrompt = extractReferencedToolSlugs(DEFAULT_SYSTEM_PROMPT, knownToolNames);
    const lineRuntimeOnly = new Set(['send_task', 'post_task_comment', 'list_task_comments']);
    for (const slug of referencedInRootPrompt) {
      if (lineRuntimeOnly.has(slug)) continue;
      expect(permitted.has(slug)).toBe(true);
      expect(isSubagentToolAvailable(slug, { currentDepth: 0 })).toBe(true);
    }
  });

  it('aligns LILKA_HARNESS_ENGINEER_SKILL and GLOBAL_LILKAGENT_PROMPT with live tool names and scoped permissions', async () => {
    const catalog = buildAllRegisteredTools();
    const knownToolNames = new Set(catalog.keys());
    const permitted = await computeProjectLilkagentPermittedTools(catalog);

    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toMatch(/\bawait_process\b/);
    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toMatch(/\bcheck_process\b/);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('execute_tools({ name: "create_task", args: { lineId, title, input } })');
    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toContain('run_line');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('post_task_comment');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('post_task_comments');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('spawn_subagent_team');

    // Global prompt uses list_model_providers and every referenced tool exists in catalog.
    expect(GLOBAL_LILKAGENT_PROMPT).toContain('list_model_providers');
    const globalRefs = extractReferencedToolSlugs(GLOBAL_LILKAGENT_PROMPT, knownToolNames);
    expect(globalRefs.length).toBeGreaterThan(10);
    for (const slug of globalRefs) {
      expect(catalog.has(slug)).toBe(true);
    }

    // Every tool referenced in LILKA_HARNESS_ENGINEER_SKILL exists in the catalog,
    // and non-desktop/non-global/non-runtime tools are permitted on local project lilkagent.
    const specialScopeTools = new Set([
      'send_task',
      'post_task_comment',
      'spawn_subagent',
      'read_trigger_source',
      'work_browser_execute',
      'work_browser_handoff',
      'work_browser_demonstrate',
      // Global-only admin & delegation tools intentionally excluded from project lilkagent:
      'delegate_to_project',
      'cloud_admin',
      'webhook_admin',
      'managed_secret_admin',
    ]);
    const skillRefs = extractReferencedToolSlugs(LILKA_HARNESS_ENGINEER_SKILL, knownToolNames);
    for (const slug of skillRefs) {
      expect(catalog.has(slug)).toBe(true);
      if (!specialScopeTools.has(slug)) {
        expect(permitted.has(slug)).toBe(true);
      }
    }
  });
});
