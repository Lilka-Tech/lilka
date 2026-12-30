import { describe, expect, it } from 'bun:test';
import { DEFAULT_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/agent-system.prompts';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import {
  CORE_SKILL_DEFINITIONS,
  LILKA_HARNESS_ENGINEER_SKILL_NAME,
  LILKA_SPECIALIST_SKILL_NAMES,
  LILKAGENT_CORE_SKILL_DEFINITIONS,
} from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { LILKA_HARNESS_ENGINEER_SKILL } from '@/server/lilka/skills/outbound/seed/harness-engineer.skill';
import {
  LILKA_STATION_IMPLEMENTER_SKILL,
  LILKA_STATION_PLANNER_SKILL,
  LILKA_STATION_QUALITY_REVIEWER_SKILL,
  LILKA_STATION_VALIDATOR_SKILL,
  LILKA_SYSTEMATIC_DEBUGGER_SKILL,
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
  const fileValidator = { validatePath: async (p: string) => p, validateWritablePath: async (p: string) => p } as never;
  const codeTools = new CodeToolsProvider(fileValidator, {} as never, {} as never).build();
  const astTools = new AstGrepToolsProvider(fileValidator).build();
  for (const [name, def] of Object.entries({ ...codeTools, ...astTools, ...MetaDiscoveryTools })) {
    catalog.set(name, { name, group: def.group });
  }
  for (const capability of AGENCY_RUNTIME_CAPABILITY_REGISTRY) {
    catalog.set(capability.name, { name: capability.name, group: 'agency-runtime' });
  }
  return catalog;
}

async function computeLilkagentPermittedTools(catalog: Map<string, { name: string; group: string }>, scope: 'project' | 'global'): Promise<Set<string>> {
  // Skill access is resolved from references at runtime, not granted as selectable tools by the seed.
  const builder = new ToolSetBuilderService({ info() {} } as never);
  const skillRefs = LILKAGENT_CORE_SKILL_DEFINITIONS.map(({ name }) => name);
  const granted = new Set([...Object.keys(MetaDiscoveryTools), ...builder.extractSkillAccessNames({ skillRefs })]);
  const toolRows = [...catalog.values()].map((item) => ({ id: item.name, name: item.name, group: item.group }));
  const agent = { id: `${scope}-lilkagent`, name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: scope === 'project' ? 'proj-1' : null };
  const seed = new WorkspaceToolsPermissionsSeed(
    { execute: async () => [agent] } as never,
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
  await seed.seedPermissions(agent.id);
  return granted;
}

// Exclude protocol fields, station modes and browser errors, not unknown tools: a misspelling must fail catalog validation.
const NON_TOOL_IDENTIFIERS = new Set([
  'code_mode',
  'tool_names',
  'line_context',
  'station_precheck_evidence',
  'quality_gate',
  'human_gate',
  'changes_required',
  'no_tab',
  'stale_webcontents',
  'execution_failed',
  'webmcp_confirm_required',
]);

function extractReferencedToolSlugs(markdown: string): string[] {
  const matches = new Set<string>();
  const codeSpanRe = /`([^`]+)`/g;
  const identRe = /\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/g;
  for (const span of markdown.matchAll(codeSpanRe)) {
    for (const ident of span[1].matchAll(identRe)) {
      const candidate = ident[1];
      if (!NON_TOOL_IDENTIFIERS.has(candidate)) {
        matches.add(candidate);
      }
    }
  }
  return [...matches].sort();
}

describe('Track 4 — Prompt, Skill, Catalog, and Permission Alignment Invariants', () => {
  it('contains zero retired slugs/params or removed concepts across prompts and skills', () => {
    const documents = [
      { name: 'GLOBAL_LILKAGENT_PROMPT', text: GLOBAL_LILKAGENT_PROMPT },
      { name: 'DEFAULT_SYSTEM_PROMPT', text: DEFAULT_SYSTEM_PROMPT },
      ...CORE_SKILL_DEFINITIONS.map(({ name, description, content }) => ({ name, text: `${description}\n${content}` })),
      { name: 'PROGRESSIVE_TOOL_INSTRUCTIONS', text: InstructionTools[PROGRESSIVE_TOOL_INSTRUCTIONS_NAME].description },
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

  it('prefers a suitable Line for authorized execution and makes specialists discoverable without inlining their procedures', () => {
    expect(DEFAULT_SYSTEM_PROMPT_VERSION).toBe('2026-12-29.project-assistant.v17');
    expect(GLOBAL_LILKAGENT_PROMPT_VERSION).toBe('2026-12-29.global-companion.v11');
    expect(DEFAULT_SYSTEM_PROMPT.length).toBeGreaterThanOrEqual(1_800);
    expect(DEFAULT_SYSTEM_PROMPT).not.toContain('run a concise `git_status`');
    expect(DEFAULT_SYSTEM_PROMPT).toStartWith(`<!-- lilkagent-project-prompt:${DEFAULT_SYSTEM_PROMPT_VERSION} -->`);
    expect(GLOBAL_LILKAGENT_PROMPT).toStartWith(`<!-- lilkagent-global-prompt:${GLOBAL_LILKAGENT_PROMPT_VERSION} -->`);
    expect(DEFAULT_SYSTEM_PROMPT.endsWith(DEFAULT_SYSTEM_PROMPT_VERSION)).toBe(false);
    expect(LILKAGENT_CORE_SKILL_DEFINITIONS.map(({ name }) => name)).toEqual([LILKA_HARNESS_ENGINEER_SKILL_NAME]);
    for (const prompt of [DEFAULT_SYSTEM_PROMPT, GLOBAL_LILKAGENT_PROMPT]) {
      expect(prompt.length).toBeLessThanOrEqual(2_500);
      expect(prompt).toContain('general-purpose');
      expect(prompt).toMatch(/honor .*chosen by the user or project/i);
      expect(prompt).toMatch(/design or configuration does not authorize execution/i);
      expect(prompt).toMatch(/strongly prefer `delivery-and-verify`.*when .*approvals fit/i);
      expect(prompt).toMatch(/explain (?:missing decisions or checks|the gap).*alternative/i);
      expect(prompt).toMatch(/in a station, (?:stay within your assignment|do only your assigned work)/i);
      expect(prompt).not.toMatch(/delegate immediately|call `create_task` immediately|before reading\/editing|check Lines first/i);
      expect(prompt.indexOf('delivery-and-verify')).toBeLessThan(prompt.indexOf('Top-Level Tools'));
      expect(prompt).toContain('search_skills');
      expect(prompt).toContain('read_skill');
      for (const name of LILKA_SPECIALIST_SKILL_NAMES) {
        const specialist = CORE_SKILL_DEFINITIONS.find((skill) => skill.name === name)!;
        expect(prompt).toContain(name);
        expect(prompt).not.toContain(specialist.content.split('\n')[0]);
      }
    }
  });

  it('keeps discovery, handoffs and role boundaries aligned across the generalist and station guides', () => {
    expect(LILKA_HARNESS_ENGINEER_SKILL.length).toBeGreaterThanOrEqual(4_000);
    expect(LILKA_HARNESS_ENGINEER_SKILL.length).toBeLessThanOrEqual(5_800);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Line-First');
    expect(LILKA_HARNESS_ENGINEER_SKILL.indexOf('Line-First')).toBeLessThan(LILKA_HARNESS_ENGINEER_SKILL.indexOf('Top-Level Discovery'));
    for (const doc of [DEFAULT_SYSTEM_PROMPT, GLOBAL_LILKAGENT_PROMPT, LILKA_HARNESS_ENGINEER_SKILL]) {
      expect(doc).toContain('list_tools');
      expect(doc).toContain('search_tools');
      expect(doc).toContain('execute_tools');
      expect(doc).toContain('code_mode: true');
      expect(doc).toContain('format: "typescript"');
      expect(doc).not.toContain('include_schema: true');
      expect(doc).toContain('create_line_workflow');
      expect(doc).toContain('create_task');
      expect(doc).not.toContain('run_line');
      expect(doc).toContain('execute_tools({ name: "create_task", args: { lineId, title, input } })');
    }

    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('Design, configuration and execution are distinct requests');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('No edits or unrestricted shell');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('`skills: []` opts out of inference');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('`stationConfig.harness`');
    for (const field of ['toolNames', 'skillNames', 'mcpNames', 'userMemory', 'projectMemory', 'knowledge', 'skillMarkdown']) {
      expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(`\`${field}\``);
    }
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('restricts access, never grants it');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('observations');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('artifacts');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('verification');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('preCheck');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('onMaxRetriesExceeded: "fail"');
    const routing = AGENCY_RUNTIME_CAPABILITY_REGISTRY.find(({ name }) => name === 'send_task')!;
    expect(routing.exposedIn).toContain('handoff');
    expect(routing.exposedIn).not.toContain('quality_gate');
    expect(routing.exposedIn).not.toContain('parallel_branch');
    for (const body of [LILKA_STATION_PLANNER_SKILL, LILKA_STATION_IMPLEMENTER_SKILL, LILKA_STATION_VALIDATOR_SKILL, LILKA_STATION_QUALITY_REVIEWER_SKILL]) {
      expect(body).toContain('<line_context>');
      expect(body).toContain('list_task_comments');
      expect(body).toContain('call `send_task` directly');
      expect(body).toContain('targetStepId');
      expect(body).toContain('instruction');
      expect(body).toMatch(/parallel branch.*return.*parent/i);
    }
    expect(LILKA_STATION_PLANNER_SKILL).toContain('Stay read-only');
    expect(LILKA_STATION_IMPLEMENTER_SKILL).toContain('does not authorize publishing');
    expect(LILKA_STATION_VALIDATOR_SKILL).toContain('Do not repair the deliverable');
    expect(LILKA_STATION_QUALITY_REVIEWER_SKILL).toMatch(/`quality_gate`: return only JSON.*`changes_required`.*`walkthrough`.*Do not call `send_task`/);
    expect(LILKA_SYSTEMATIC_DEBUGGER_SKILL).toContain('For diagnosis only, stop');
    expect(LILKA_SYSTEMATIC_DEBUGGER_SKILL).toContain('When a fix is authorized');

    for (const def of STATION_SKILL_DEFINITIONS) {
      expect(LILKA_HARNESS_ENGINEER_SKILL).toContain(def.name);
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
    const permitted = await computeLilkagentPermittedTools(catalog, 'project');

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
      'list_projects',
      'delegate_to_project',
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

    const referencedInRootPrompt = extractReferencedToolSlugs(DEFAULT_SYSTEM_PROMPT);
    for (const slug of referencedInRootPrompt) {
      if (catalog.get(slug)?.group === 'agency-runtime') continue;
      expect(permitted).toContain(slug);
      expect(isSubagentToolAvailable(slug, { currentDepth: 0 })).toBe(true);
    }
  });

  it('checks every skill against the live catalog and distinguishes global-only tools from local permissions', async () => {
    const catalog = buildAllRegisteredTools();
    const permitted = await computeLilkagentPermittedTools(catalog, 'project');
    const global = await computeLilkagentPermittedTools(catalog, 'global');

    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toMatch(/\bawait_process\b/);
    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toMatch(/\bcheck_process\b/);
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('execute_tools({ name: "create_task", args: { lineId, title, input } })');
    expect(LILKA_HARNESS_ENGINEER_SKILL).not.toContain('run_line');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('post_task_comment');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('post_task_comments');
    expect(LILKA_HARNESS_ENGINEER_SKILL).toContain('spawn_subagent_team');

    // Global prompt uses list_model_providers and every referenced tool exists in catalog.
    expect(GLOBAL_LILKAGENT_PROMPT).toContain('list_model_providers');
    const globalRefs = extractReferencedToolSlugs(GLOBAL_LILKAGENT_PROMPT);
    expect(globalRefs.length).toBeGreaterThan(10);
    for (const slug of globalRefs) {
      expect(global).toContain(slug);
    }

    for (const { name, content } of CORE_SKILL_DEFINITIONS) {
      const unknown = extractReferencedToolSlugs(content).filter((slug) => !catalog.has(slug));
      expect({ name, unknown }).toEqual({ name, unknown: [] });
    }
    for (const slug of extractReferencedToolSlugs(LILKA_HARNESS_ENGINEER_SKILL)) {
      if (catalog.get(slug)?.group === 'agency-runtime') continue;
      const globalOnly = slug === 'list_projects' || slug === 'delegate_to_project';
      expect(globalOnly ? global : permitted).toContain(slug);
    }
  });
});
