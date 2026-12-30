import { readdir, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { DotAgentsDeferredTask, DotAgentsMemoryRuntimeInput } from '@/server/lilka/hooks/application/runtime/dotagents-memory-runtime.contract';
import { SessionReadCache } from '@/server/lilka/hooks/application/runtime/session-read-cache';
import { DotAgentsMemoryHooksService } from '@/server/lilka/hooks/application/services/dotagents-memory-hooks.service';
import {
  type ConsolidationDecision,
  type ConsolidationResult,
  DotAgentsConsolidationService,
} from '@/server/lilka/memories/domain/services/dotagents-consolidation.service';
import { DotAgentsMemoryFilesService } from '@/server/lilka/memories/domain/services/dotagents-memory-files.service';
import { type DotAgentsMemoryRoot, DotAgentsMemoryScopeService } from '@/server/lilka/memories/domain/services/dotagents-memory-scope.service';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { matchesDotAgentsGlob, normalizeGlobList } from '@/server/shared/dotagents/dotagents-glob';
import {
  type DotAgentsMemoryHookDefinition,
  type DotAgentsMemoryHookEvent,
  type MemoryPolicyConfig,
  type ParsedFactLine,
} from '@/server/shared/dotagents/dotagents-memory.schema';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents/dotagents-slug';
import { parseFrontmatterMarkdown } from '@/server/shared/dotagents/dotagents-yaml.codec';

export type { DotAgentsMemoryRuntimeInput };

export interface DotAgentsMemoryRuntimeOutput {
  state: Record<string, unknown>;
  toolInput?: Record<string, unknown>;
  deferredTasks: DotAgentsDeferredTask[];
}

// Assembly is the first point where injected context is consumed by the prompt.
const INTERNAL_EVENTS: readonly (readonly [string, DotAgentsMemoryHookEvent])[] = [
  ['session_start', 'SessionStart'],
  ['user_message_before', 'SessionStart'],
  ['tool_calling_before', 'PreToolUse'],
  ['context_compression_before', 'PreCompact'],
  ['context_compression_after', 'Compact'],
  ['session_reset', 'SessionReset'],
  ['agent_message_after', 'Stop'],
];

const DEFAULT_HIERARCHY_TARGETS = [
  DOTAGENTS_LAYOUT.agentsMd,
  DOTAGENTS_LAYOUT.memoryBriefFile,
  DOTAGENTS_LAYOUT.memoryDomainsOverviewFile,
  DOTAGENTS_LAYOUT.memoryWorkOverviewFile,
  `${DOTAGENTS_LAYOUT.skillsDir}/*/SKILL.md`,
];
const DEFAULT_EDIT_TOOLS = ['edit_file', 'write_file', 'multi_edit', 'file_write', 'file_replace_text'];
const AGENTS_MD_CANDIDATES = ['agents.md', 'AGENTS.md'];

/**
 * Executes the declarative `.agents/hooks/memory.yaml` actions next to the
 * database-backed hook plan. Content is returned as plain sections, which the
 * context composer passes through unchanged.
 */
@Injectable()
export class DotAgentsMemoryHookRuntime {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly scope: DotAgentsMemoryScopeService,
    private readonly hooks: DotAgentsMemoryHooksService,
    private readonly files: DotAgentsMemoryFilesService,
    private readonly readCache: SessionReadCache,
    private readonly consolidation: DotAgentsConsolidationService,
  ) {}

  async run(input: DotAgentsMemoryRuntimeInput): Promise<DotAgentsMemoryRuntimeOutput> {
    const event = INTERNAL_EVENTS.find(([name]) => name === input.eventName)?.[1];
    if (!event) return { state: input.state, deferredTasks: [] };

    const project = input.projectId ? await this.projects.findById(input.projectId) : null;
    const roots: DotAgentsMemoryRoot[] = project ? await this.scope.rootsForProject(project) : [{ scope: 'user', root: this.scope.userRoot() }];
    const definitions = await this.hooks.definitionsFor(event, roots);
    if (definitions.length === 0) return { state: input.state, deferredTasks: [] };

    const { config } = await this.scope.effectivePolicy(roots);
    const sessionKey = input.conversationId ?? input.runId ?? 'global';
    let state = input.state;
    const toolInput = input.toolInput ?? undefined;
    const deferredTasks: DotAgentsMemoryRuntimeOutput['deferredTasks'] = [];

    for (const definition of definitions) {
      switch (definition.action) {
        case 'inject_hierarchy':
          state = await this.injectHierarchy(state, definition, roots, sessionKey, input.stationHarness);
          break;
        case 'enforce_glob_read':
          state = await this.enforceGlobRead(state, definition, roots, sessionKey, input.toolName ?? null, toolInput);
          break;
        case 'enforce_work_artifacts':
          await this.enforceWorkArtifacts(state, config, roots);
          break;
        case 'validate_env_drift':
          state = await this.validateEnvDrift(state, definition, roots, input.toolName ?? null);
          break;
        case 'clear_session_read_cache':
          this.readCache.clear(sessionKey);
          break;
        case 'update_work_history':
          await this.updateWorkHistory(state, config, roots, input);
          break;
        case 'run_agent_task':
          if (definition.prompt_ref?.includes('consolidator')) {
            const runs: ({ scope: string } & ConsolidationResult)[] = [];
            for (const root of this.scope.orderFor(roots)) {
              runs.push({
                scope: root.scope,
                ...(await this.consolidation.consolidate(root.root, async (fact) => classifyCandidateFact(fact), config)),
              });
            }
            state = { ...state, dotAgentsConsolidation: runs };
            break;
          }
          deferredTasks.push({
            id: definition.id,
            action: definition.action,
            ...(definition.model_tier ? { modelTier: definition.model_tier } : {}),
            ...(definition.prompt_ref ? { promptRef: definition.prompt_ref } : {}),
            ...(definition.prompt_ref ? { prompt: (await this.resolvePrompt(roots, definition.prompt_ref)) ?? undefined } : {}),
            ...(definition.outputs ? { outputs: definition.outputs } : {}),
          });
          break;
      }
    }

    if (deferredTasks.length > 0) {
      state = { ...state, dotAgentsDeferredTasks: deferredTasks };
    }
    return { state, ...(toolInput ? { toolInput } : {}), deferredTasks };
  }

  /** First prompt file found in technical precedence order. */
  private async resolvePrompt(roots: DotAgentsMemoryRoot[], promptRef: string): Promise<string | null> {
    for (const root of this.scope.orderFor(roots)) {
      const content = await readFile(join(root.root, promptRef), 'utf8').catch(() => null);
      if (content !== null) return content;
    }
    return null;
  }

  private async injectHierarchy(
    state: Record<string, unknown>,
    definition: DotAgentsMemoryHookDefinition,
    roots: DotAgentsMemoryRoot[],
    sessionKey: string,
    station: DotAgentsMemoryRuntimeInput['stationHarness'],
  ): Promise<Record<string, unknown>> {
    const ordered = this.scope.communicationOrder(roots);
    const memoryRoots = ordered.filter(({ scope }) => (scope === 'user' ? station?.userMemory : station?.projectMemory) !== false);
    const targets = definition.targets?.length ? definition.targets : DEFAULT_HIERARCHY_TARGETS;
    let next = state;
    for (const target of targets) {
      // Hierarchy entries are rendered as instructions, so select eligible memory roots before reading.
      const candidates = isGeneralInstruction(target) ? ordered : memoryRoots;
      const isGlob = target.includes('*');
      const files = target === 'agents.md' ? AGENTS_MD_CANDIDATES : [target];
      for (const root of candidates) {
        if (isGlob) {
          next = await this.injectGlobTarget(next, root, target, sessionKey);
          continue;
        }
        const content = await readFirstExisting(root.root, files);
        if (!content) continue;
        next = appendSection(next, 'instructions', `# ${target} (${root.scope})\n${content}`);
        this.readCache.mark(sessionKey, `${root.root}:${target}`);
        break;
      }
    }
    return next;
  }

  private async injectGlobTarget(
    state: Record<string, unknown>,
    root: DotAgentsMemoryRoot,
    target: string,
    sessionKey: string,
  ): Promise<Record<string, unknown>> {
    const [prefix, suffix] = target.split('*');
    const directory = join(root.root, prefix);
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    let next = state;
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const relative = `${prefix}${entry.name}${suffix}`;
      const key = `${root.root}:${relative}`;
      if (this.readCache.has(sessionKey, key)) continue;
      const source = await readFile(join(root.root, relative), 'utf8').catch(() => null);
      if (!source) continue;
      const { frontmatter } = parseFrontmatterMarkdown(source);
      const name = typeof frontmatter.name === 'string' ? frontmatter.name : entry.name;
      const description = typeof frontmatter.description === 'string' ? frontmatter.description : '';
      next = appendSection(next, 'instructions', `- ${name}${description ? `: ${description}` : ''}`);
      this.readCache.mark(sessionKey, key);
    }
    return next;
  }

  private async enforceGlobRead(
    state: Record<string, unknown>,
    definition: DotAgentsMemoryHookDefinition,
    roots: DotAgentsMemoryRoot[],
    sessionKey: string,
    toolName: string | null,
    toolInput?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const tools = definition.match_tools?.length ? definition.match_tools : DEFAULT_EDIT_TOOLS;
    if (!toolName || !tools.includes(toolName) || !toolInput) return state;
    const target = stringField(toolInput, ['path', 'file_path', 'filePath', 'target', 'file']);
    if (!target) return state;

    const ordered = this.scope.orderFor(roots, definition.resolution_order ?? undefined);
    let next = state;
    for (const root of ordered) {
      const match = await this.matchDomain(root, target);
      if (!match) continue;
      for (const file of match.files) {
        const key = `${root.root}:${file.path}`;
        if (this.readCache.has(sessionKey, key)) continue;
        next = appendSection(next, 'memory', `# ${match.domain} (${root.scope})\n${file.content}`);
        this.readCache.mark(sessionKey, key);
      }
      break;
    }
    return next;
  }

  private async matchDomain(root: DotAgentsMemoryRoot, target: string): Promise<{ domain: string; files: { path: string; content: string }[] } | null> {
    const domainsRoot = join(root.root, DOTAGENTS_LAYOUT.memoryDomainsDir);
    const entries = await readdir(domainsRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const overview = await readFile(join(domainsRoot, entry.name, 'overview.md'), 'utf8').catch(() => null);
      if (!overview) continue;
      const { frontmatter } = parseFrontmatterMarkdown(overview);
      const globs = normalizeGlobList(frontmatter.globs ?? frontmatter.triggers);
      if (!globs.some((glob) => matchesDotAgentsGlob(glob, target))) continue;
      const files = await readdir(join(domainsRoot, entry.name)).catch(() => []);
      const events: { path: string; content: string }[] = [];
      for (const file of files.sort()) {
        if (!file.endsWith('.md') || file === 'overview.md') continue;
        const content = await readFile(join(domainsRoot, entry.name, file), 'utf8').catch(() => null);
        if (content) events.push({ path: join(DOTAGENTS_LAYOUT.memoryDomainsDir, entry.name, file), content });
      }
      return { domain: entry.name, files: events };
    }
    return null;
  }

  private async enforceWorkArtifacts(state: Record<string, unknown>, config: MemoryPolicyConfig, roots: DotAgentsMemoryRoot[]): Promise<void> {
    if (!config.work.enforce_artifacts) return;
    const slug = typeof state.workSlug === 'string' ? state.workSlug : undefined;
    if (!slug) return;
    for (const root of this.scope.orderFor(roots)) {
      const artifacts = await this.files.readWorkArtifacts(root.root, slug);
      if (!artifacts.investigation && !artifacts.direction && !artifacts.tasks) continue;
      const missing = Object.entries(artifacts)
        .filter(([, present]) => !present)
        .map(([name]) => name);
      if (missing.length > 0) throw new Error(`DOTAGENTS_WORK_ARTIFACTS_MISSING: ${missing.join(', ')} (${root.scope})`);
      return;
    }
  }

  private async validateEnvDrift(
    state: Record<string, unknown>,
    definition: DotAgentsMemoryHookDefinition,
    roots: DotAgentsMemoryRoot[],
    toolName: string | null,
  ): Promise<Record<string, unknown>> {
    const tools = definition.match_tools?.length ? definition.match_tools : ['run_skill_script', 'bash', 'run_shell'];
    if (toolName && !tools.includes(toolName)) return state;
    const warnings: string[] = [];
    for (const root of roots) {
      if (root.scope === 'user') continue;
      const drift = await envDrift(root.root);
      if (drift.missingInEnv.length) warnings.push(`${root.scope} .env missing: ${drift.missingInEnv.join(', ')}`);
      const skillRoot = join(root.root, 'skills');
      for (const skill of await readdir(skillRoot, { withFileTypes: true }).catch(() => [])) {
        if (!skill.isDirectory()) continue;
        const skillDrift = await envDrift(join(skillRoot, skill.name));
        if (skillDrift.missingInEnv.length) warnings.push(`skill ${skill.name} .env missing: ${skillDrift.missingInEnv.join(', ')}`);
      }
    }
    if (warnings.length === 0) return state;
    return appendSection(state, 'memory', `# Environment drift\n- ${warnings.join('\n- ')}`);
  }

  private async updateWorkHistory(
    state: Record<string, unknown>,
    config: MemoryPolicyConfig,
    roots: DotAgentsMemoryRoot[],
    input: DotAgentsMemoryRuntimeInput,
  ): Promise<void> {
    const target = this.scope.orderFor(roots)[0];
    if (!target) return;
    const maxBytes = config.work.history_max_bytes;
    const now = new Date();
    const summary = firstLine(typeof state.workHistoryEntry === 'string' ? state.workHistoryEntry : typeof state.query === 'string' ? state.query : '');
    const entry = [
      `## ${now.toISOString().slice(0, 16).replace('T', ' ')}`,
      `- conversation: ${input.conversationId ?? input.runId ?? 'unknown'}`,
      ...(summary ? [`- ${summary}`] : []),
    ].join('\n');
    await this.files.updateWorkHistory(target.root, maxBytes, entry);
  }
}

function appendSection(state: Record<string, unknown>, section: 'instructions' | 'memory', content: string): Record<string, unknown> {
  const next = structuredClone(state);
  const context = isObject(next.context) ? next.context : {};
  const sections = isObject(context.sections) ? context.sections : {};
  const values = Array.isArray(sections[section]) ? (sections[section] as unknown[]) : [];
  sections[section] = [...values, content];
  context.sections = sections;
  next.context = context;
  return next;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringField(input: Record<string, unknown>, fieldNames: string[]): string | null {
  for (const name of fieldNames) {
    const value = input[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function isGeneralInstruction(target: string): boolean {
  const path = posix.normalize(target.replaceAll('\\', '/'));
  return AGENTS_MD_CANDIDATES.includes(path) || path.startsWith(`${DOTAGENTS_LAYOUT.skillsDir}/`);
}

async function readFirstExisting(root: string, candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    const content = await readFile(join(root, candidate), 'utf8').catch(() => null);
    if (content !== null) return content;
  }
  return null;
}

async function envDrift(root: string): Promise<{ missingInEnv: string[] }> {
  const example = await readFile(join(root, '.env.example'), 'utf8').catch(() => null);
  if (!example) return { missingInEnv: [] };
  const env = (await readFile(join(root, '.env'), 'utf8').catch(() => '')) ?? '';
  const keys = (source: string) =>
    new Set(
      source
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => line.split('=')[0]?.trim())
        .filter((key): key is string => Boolean(key)),
    );
  const expected = keys(example);
  const actual = keys(env);
  return { missingInEnv: [...expected].filter((key) => !actual.has(key)) };
}

function firstLine(value: string): string {
  return (value.split(/\r?\n/).find((line) => line.trim()) ?? '').trim().slice(0, 200);
}

/**
 * Classifies a fact line produced by `publish_memory_candidates`. The model
 * already decided the candidate kind and operation; the consolidator maps that
 * decision into the DotAgents buckets. Unknown lines stay pending for a model.
 */
export function classifyCandidateFact(fact: ParsedFactLine): ConsolidationDecision | null {
  const match = /^candidate:([a-z]+) ([a-z-]+) :: (.*?) :: (.*)$/.exec(fact.text);
  if (!match) return null;
  const [, kind, operation, title, reason] = match;
  if (operation === 'discard') return { classification: 'discard' };
  const content = reason ? `${title}: ${reason}` : title;
  if (kind === 'preference') return { classification: 'behavior', content };
  if (kind === 'procedure') return { classification: 'skill', target: title, content };
  return { classification: 'domain', target: title, event: kind, content };
}
