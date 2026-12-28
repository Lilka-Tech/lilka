import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  LILKA_STATION_IMPLEMENTER_SKILL_NAME,
  LILKA_STATION_PLANNER_SKILL_NAME,
  LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
  LILKA_STATION_VALIDATOR_SKILL_NAME,
} from '@/server/lilka/skills/outbound/seed/station-skills.seed';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { isFailStepKind, isFinalStepKind } from '@/server/shared/constants/step-kind.constants';
import { DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { PortableAgencyCodec } from '@/server/shared/portable/portable-resource.codecs';
import type { StepMaxRetriesExceededPolicy, StepPreCheckConfig, StepStationConfig } from '@/server/shared/types/agency.type';

type LineScope = 'project' | 'global';

export type LineWorkflowTemplateName = 'plan-execute-validate-review' | 'execute-and-review';

export const DEFAULT_DELIVERY_LINE_NAME = 'delivery-and-verify';

const VALID_LINE_TEMPLATES = new Set<LineWorkflowTemplateName>(['plan-execute-validate-review', 'execute-and-review']);
const PLANNER_ROLE_PATTERN = /\bplan(?:ner|ning)?\b|\bspec\b|analyst|requirements/i;
const VALIDATOR_ROLE_PATTERN = /\bvalidat(?:or|ion)\b|\btest(?:er|ing)?\b|\bqa\b|\bverif(?:ier|ication)\b/i;

const PLANNER_TOOLS = [
  'file_list',
  'file_read',
  'file_read_range',
  'file_find',
  'file_stat',
  'grep_search',
  'project_structure',
  'git_status',
  'git_diff',
] as const;
const EXECUTOR_TOOLS = [
  'file_list',
  'file_read',
  'file_read_range',
  'file_find',
  'file_stat',
  'file_diff',
  'grep_search',
  'file_write',
  'file_replace_text',
  'file_edit_range',
  'file_delete',
  'ast_edit',
  'git_status',
  'git_diff',
  'run_shell',
] as const;
const VALIDATOR_TOOLS = [
  'file_list',
  'file_read',
  'file_read_range',
  'file_find',
  'file_stat',
  'file_diff',
  'grep_search',
  'file_write',
  'file_replace_text',
  'file_edit_range',
  'file_delete',
  'git_status',
  'git_diff',
  'run_shell',
] as const;
const QUALITY_REVIEWER_TOOLS = [
  'file_list',
  'file_read',
  'file_read_range',
  'file_find',
  'file_stat',
  'file_diff',
  'grep_search',
  'git_status',
  'git_diff',
  'run_shell',
] as const;

interface LineWorkflowTemplateBlueprint {
  agents: Record<string, unknown>[];
  stations: Record<string, unknown>[];
  entryStation: string;
}

function buildPlannerAgentSpec(): Record<string, unknown> {
  return {
    name: 'Planner',
    description: 'Strictly read-only understanding and planning station that extracts a numbered Execution & Verification Plan.',
    systemPrompt:
      'You are a strictly read-only understanding and planning station. Check list_task_comments for prior context and inspect the task brief, existing interfaces, baseline tests, and workspace/environment without modifying, creating, or deleting anything. Never invent stricter rejections or alter baseline behavior unless explicitly required. Extract a numbered Execution & Verification Plan covering REQ-1..N, PROHIBITION-1..M, PROTECTED-BOUNDARIES, EDGE-CASES (empty/duplicate/boundary/ordering/nested/failure interactions), and VALIDATION-PLAN, record durable notes via post_task_comment when relevant, and call send_task directly to Executor (or Failed with label "falha" on an unrecoverable blocker).',
    toolIds: [...PLANNER_TOOLS],
    toolUseMode: 'tool_names',
    defaultSkills: [LILKA_STATION_PLANNER_SKILL_NAME],
  };
}

function buildExecutorAgentSpec(nextStationName: 'Validator' | 'QualityReviewer'): Record<string, unknown> {
  const planReference = nextStationName === 'Validator' ? 'Original task and the Execution & Verification Plan' : 'Original task';
  return {
    name: 'Executor',
    description: 'Execution and delivery station that fulfills all requirements, edge cases, protected boundaries, and prohibitions.',
    systemPrompt: `You are the execution and delivery station. Check list_task_comments and read existing artifacts and baseline tests before editing, cross-check ${planReference} (Original task wins on any conflict), preserve baseline behavior unless explicitly overridden, satisfy every requirement, boundary case, and prohibition, perform mechanical self-checks, leave zero scratch artifacts, record durable findings via post_task_comment when relevant, and call send_task directly to ${nextStationName} with observations, artifacts, and verification (or Failed with label "falha" on an unrecoverable blocker).`,
    toolIds: [...EXECUTOR_TOOLS],
    toolUseMode: 'tool_names',
    defaultSkills: [LILKA_STATION_IMPLEMENTER_SKILL_NAME],
  };
}

function buildValidatorAgentSpec(): Record<string, unknown> {
  return {
    name: 'Validator',
    description: 'Independent adversarial testing and validation station that falsifies edge cases, constraints, and modes directly against Original task.',
    systemPrompt:
      'You are the independent adversarial testing and validation station. Check list_task_comments and re-read Original task directly as sovereign ground truth—never blindly mirror Planner or Executor assumptions. Inspect delivered code line-by-line and run adversarial checks covering empty/single/duplicate/boundary inputs, ordering/tie-breaking, nested/quoted/malformed inputs, concurrency/failure/rollback paths, exact error types, prohibitions, and multi-mode/build parity. Never rewrite core deliverable scope; record durable findings via post_task_comment, capture exact minimal reproducers for defects, leave zero temporary clutter, and call send_task directly to QualityReviewer (or back to Executor for clear defects, or Failed with label "falha" on an unrecoverable blocker).',
    toolIds: [...VALIDATOR_TOOLS],
    toolUseMode: 'tool_names',
    defaultSkills: [LILKA_STATION_VALIDATOR_SKILL_NAME],
  };
}

function buildQualityReviewerAgentSpec(): Record<string, unknown> {
  return {
    name: 'QualityReviewer',
    description:
      'Independent read-only adversarial quality and compliance reviewer that audits artifacts, validation evidence, and constraints and routes natively via send_task.',
    systemPrompt:
      'You are an independent strictly read-only adversarial quality and compliance reviewer (author != verifier). Never edit, create, or delete project artifacts. Check list_task_comments and verify EVERY clause of Original task directly against delivered code and Validator evidence—challenge any assumption shared upstream (unrequested throws on valid empty inputs, reversed ordering, untouched edge cases) and run read-only adversarial probes via run_shell when risky logic appears. Mechanically grep every modified/created file for every prohibition before approving, never flag untouched Pre-existing uncommitted files, record durable findings via post_task_comment when relevant, and route natively via send_task: target Completed with label "concluído" and a REQUIRED substantive walkthrough (artifacts changed, validations run with real outcomes, requirements & constraints verified, caveats) when approved; target Executor with numbered defects and minimal fixes when rework is needed; or target Failed with label "falha" on an unrecoverable blocker.',
    toolIds: [...QUALITY_REVIEWER_TOOLS],
    toolUseMode: 'tool_names',
    defaultSkills: [LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME],
  };
}

function buildQualityReviewerStationSpec(): Record<string, unknown> {
  return {
    name: 'QualityReviewer',
    stationKind: 'normal',
    agentName: 'QualityReviewer',
    description:
      'Independent read-only adversarial quality and compliance reviewer that routes via send_task to Completed (with walkthrough), Executor (rework), or Failed.',
    nextStations: ['Executor', 'completed', 'failed'],
    maxRetries: 3,
    preCheck: { mode: 'auto' },
  };
}

function buildLineWorkflowTemplate(template: LineWorkflowTemplateName): LineWorkflowTemplateBlueprint {
  if (template === 'plan-execute-validate-review') {
    return {
      agents: [buildPlannerAgentSpec(), buildExecutorAgentSpec('Validator'), buildValidatorAgentSpec(), buildQualityReviewerAgentSpec()],
      stations: [
        {
          name: 'Planner',
          stationKind: 'normal',
          agentName: 'Planner',
          description: 'Read-only understanding, scoping, and numbered Execution & Verification Plan extraction.',
          nextStations: ['Executor', 'failed'],
        },
        {
          name: 'Executor',
          stationKind: 'normal',
          agentName: 'Executor',
          description: 'Execute and deliver all requirements, edge cases, protected boundaries, and prohibitions from the plan.',
          nextStations: ['Validator', 'failed'],
        },
        {
          name: 'Validator',
          stationKind: 'normal',
          agentName: 'Validator',
          description: 'Independent testing and validation of requirements, edge cases, constraints, and applicable modes.',
          nextStations: ['QualityReviewer', 'Executor', 'failed'],
        },
        buildQualityReviewerStationSpec(),
      ],
      entryStation: 'Planner',
    };
  }
  return {
    agents: [buildExecutorAgentSpec('QualityReviewer'), buildQualityReviewerAgentSpec()],
    stations: [
      {
        name: 'Executor',
        stationKind: 'normal',
        agentName: 'Executor',
        description: 'Execute and deliver all requirements, edge cases, protected boundaries, and prohibitions from the request.',
        nextStations: ['QualityReviewer', 'failed'],
      },
      buildQualityReviewerStationSpec(),
    ],
    entryStation: 'Executor',
  };
}

export function buildDefaultDeliveryLineInput(options?: { modelAgnostic?: boolean }): Record<string, unknown> {
  const blueprint = buildLineWorkflowTemplate('plan-execute-validate-review');
  const agents = options?.modelAgnostic ? blueprint.agents.map((agent) => ({ ...agent, executionSequence: [] })) : blueprint.agents;
  return {
    name: DEFAULT_DELIVERY_LINE_NAME,
    description:
      'Reusable domain-agnostic 4-station Line: understanding & planning, execution, testing & validation, and independent quality review with executive walkthrough.',
    scope: 'global',
    template: 'plan-execute-validate-review',
    agents,
  };
}

interface EnsuredWorkflowAgent {
  id: string;
  name: string;
  action: 'created' | 'reused';
  grantedToolCount?: number;
  grantedSkillCount?: number;
  grantedMcpCount?: number;
  hookPack?: string | null;
  hookPackWarning?: string;
}

export interface LineWorkflowDeps {
  queryAgencies: { execute(projectId?: never): Promise<AgencyEntity[]> };
  createAgency: { execute(data: Record<string, unknown>): Promise<AgencyEntity> };
  updateAgency: { execute(id: never, data: Record<string, unknown>): Promise<AgencyEntity> };
  deleteAgency: { execute(id: never): Promise<unknown> };
  queryStepsByAgency: { execute(agencyId: string): Promise<StepEntity[]> };
  queryStep: { execute(id: string): Promise<StepEntity | null> };
  createStep: { execute(data: Record<string, unknown>): Promise<StepEntity> };
  updateStep: { execute(data: Record<string, unknown>): Promise<StepEntity | null> };
  queryAgents: { execute(): Promise<AgentEntity[]> };
  queryAgentById: { execute(id: never): Promise<AgentEntity | null> };
  ensureAgent: (spec: Record<string, unknown>, projectId: string | null, callerAgentId: string | null) => Promise<EnsuredWorkflowAgent>;
  syncGlobalLine: (agency: AgencyEntity, steps?: StepEntity[]) => Promise<void>;
}

interface ParsedParallelTaskSpec {
  name: string;
  description: string;
  agentName?: string;
  agentId?: string;
  maxRetries?: number;
}

interface ParsedStationSpec {
  name: string;
  stationKind: 'normal' | 'quality_gate' | 'human_gate';
  description?: string;
  agentName?: string;
  agentId?: string;
  subLineId?: string;
  nextStations?: string[];
  returnStation?: string;
  maxRetries?: number;
  stationConfig?: StepStationConfig;
  parallelTasks?: ParsedParallelTaskSpec[];
}

interface ParsedWorkflowInput {
  name: string;
  description: string;
  ownerProjectId: string | null;
  scope: LineScope;
  outputPath: string;
  reuseExisting: boolean;
  agents: Record<string, unknown>[];
  stations: ParsedStationSpec[];
  entryStation?: string;
}

interface CreatedStationRecord {
  id: string;
  name: string;
  stepKind: 'normal' | 'quality_gate' | 'human_gate';
  agentId: string | null;
  subAgencyId: string | null;
  maxRetries: number | null;
  stationConfig: StepStationConfig | null;
  parallelChildIds: string[];
  allowedNextStepIds: string[];
  returnStepId: string | null;
  spec: ParsedStationSpec;
}

const RESERVED_STATION_NAMES = new Set(['completed', 'failed', 'final', 'fail']);
const VALID_LINE_SCOPES = new Set<unknown>([undefined, 'project', 'global']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TERMINAL_STATION_ALIASES = new Map<string, 'completed' | 'failed'>([
  ['completed', 'completed'],
  ['final', 'completed'],
  ['failed', 'failed'],
  ['fail', 'failed'],
]);

interface AgentLookupContext {
  deps: LineWorkflowDeps;
  contextLabel: string;
  ensured: { byName: Map<string, EnsuredWorkflowAgent>; byId: Map<string, EnsuredWorkflowAgent> };
  catalogAgents: readonly AgentEntity[];
  ownerProjectId: string | null;
}

interface StationCreationContext {
  deps: LineWorkflowDeps;
  agencyId: string;
  ensured: { byName: Map<string, EnsuredWorkflowAgent>; byId: Map<string, EnsuredWorkflowAgent> };
  catalogAgents: readonly AgentEntity[];
  ownerProjectId: string | null;
}

interface ResolvedParallelTask {
  name: string;
  description: string;
  agentId: string;
  maxRetries?: number;
}

interface StationReferenceLookup {
  byName: Map<string, CreatedStationRecord>;
  byId: Map<string, CreatedStationRecord>;
  completedStationId: string | null;
  failedStationId: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function parseOptionalMaxRetries(raw: unknown, contextLabel: string): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 10) {
    throw new Error(`Invalid maxRetries on ${contextLabel}: expected an integer between 1 and 10.`);
  }
  return raw;
}

function parseParallelTaskSpecs(raw: unknown, stationName: string): ParsedParallelTaskSpec[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length < 2) {
    throw new Error(`Station "${stationName}" parallelTasks must contain at least 2 branches.`);
  }
  return raw.map((entry, idx) => {
    if (!isRecord(entry)) throw new Error(`Station "${stationName}" parallelTasks[${idx}] must be an object.`);
    const name = optionalTrimmedString(entry.name);
    const description = typeof entry.description === 'string' ? entry.description : '';
    if (!name) throw new Error(`Station "${stationName}" parallelTasks[${idx}] requires a non-empty name.`);
    const agentId = optionalTrimmedString(entry.agentId);
    const agentName = optionalTrimmedString(entry.agentName);
    if (!agentId && !agentName) {
      throw new Error(`Parallel branch "${name}" in station "${stationName}" requires agentId or agentName.`);
    }
    return {
      name,
      description,
      agentId,
      agentName,
      maxRetries: parseOptionalMaxRetries(entry.maxRetries, `parallel branch "${name}"`),
    };
  });
}

function optionalStringField(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function firstTrimmedString(primary: unknown, fallback: unknown): string | undefined {
  return optionalTrimmedString(primary) ?? optionalTrimmedString(fallback);
}

function firstDefinedOrNull<T>(primary: T | null | undefined, fallback: T | null | undefined): T | null {
  return primary ?? fallback ?? null;
}

function resolveEntityRefId(directId: string | null | undefined, relation?: { id?: string | null } | null): string | null {
  return directId ?? relation?.id ?? null;
}

function resolveEntityName(relation?: { name?: string | null } | null): string | null {
  return relation?.name ?? null;
}

function formatScopedRef(prefix: string, id: string | null | undefined): string | null {
  return id ? `${prefix}:${id}` : null;
}

function parseUniqueStationName(rawName: unknown, index: number, seenNames: Set<string>): string {
  const name = optionalTrimmedString(rawName);
  if (!name) throw new Error(`stations[${index}] requires a non-empty name.`);
  const lower = name.toLowerCase();
  if (RESERVED_STATION_NAMES.has(lower)) {
    throw new Error(`Station name "${name}" is reserved for terminal stations.`);
  }
  if (seenNames.has(lower)) {
    throw new Error(`Duplicate station name "${name}" in create_line_workflow.`);
  }
  seenNames.add(lower);
  return name;
}

function parseStationKind(raw: Record<string, unknown>, stationName: string): 'normal' | 'quality_gate' | 'human_gate' {
  const rawKind = raw.stationKind ?? raw.stepKind ?? 'normal';
  if (rawKind !== 'normal' && rawKind !== 'quality_gate' && rawKind !== 'human_gate') {
    throw new Error(`Invalid stationKind "${String(rawKind)}" on station "${stationName}": expected "normal", "quality_gate", or "human_gate".`);
  }
  return rawKind;
}

function parseNextStations(raw: unknown, stationName: string): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error(`Station "${stationName}" nextStations must be an array of station names or IDs.`);
  }
  return raw.map((entry) => String(entry).trim()).filter(Boolean);
}

function parseOnMaxRetriesExceeded(raw: unknown, stationName: string): StepMaxRetriesExceededPolicy | undefined {
  if (raw === undefined) return undefined;
  if (raw !== 'fail' && raw !== 'bypass') {
    throw new Error(`Invalid onMaxRetriesExceeded "${String(raw)}" on station "${stationName}": expected "fail" or "bypass".`);
  }
  return raw;
}

function parsePreCheckTimeoutMs(raw: unknown, stationName: string): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1_000 || raw > 1_800_000) {
    throw new Error(`Invalid preCheck.timeoutMs on station "${stationName}": expected an integer between 1000 and 1800000.`);
  }
  return raw;
}

function parseOptionalPreCheckArgs(raw: unknown, stationName: string): Record<string, unknown> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw new Error(`Station "${stationName}" preCheck.args must be an object.`);
  return raw;
}

function parsePreCheckMode(raw: unknown, stationName: string): 'auto' | undefined {
  if (raw === undefined) return undefined;
  if (raw === 'auto') return 'auto';
  throw new Error(`Invalid preCheck.mode "${String(raw)}" on station "${stationName}": expected "auto".`);
}

function parsePreCheckSource(raw: Record<string, unknown>, stationName: string): StepPreCheckConfig {
  const config: StepPreCheckConfig = {};
  const mode = parsePreCheckMode(raw.mode, stationName);
  const command = optionalTrimmedString(raw.command);
  const toolName = optionalTrimmedString(raw.toolName);
  if (mode) config.mode = mode;
  if (command) config.command = command;
  if (toolName) config.toolName = toolName;
  if (Object.keys(config).length === 0) {
    throw new Error(`Station "${stationName}" preCheck must define mode: "auto", command, or toolName.`);
  }
  return config;
}

function parsePreCheckOptions(raw: Record<string, unknown>, stationName: string): Pick<StepPreCheckConfig, 'args' | 'timeoutMs'> {
  const args = parseOptionalPreCheckArgs(raw.args, stationName);
  const timeoutMs = parsePreCheckTimeoutMs(raw.timeoutMs, stationName);
  return {
    ...(args ? { args } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  };
}

function parsePreCheck(raw: unknown, stationName: string): StepPreCheckConfig | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw new Error(`Station "${stationName}" preCheck must be an object.`);
  return {
    ...parsePreCheckSource(raw, stationName),
    ...parsePreCheckOptions(raw, stationName),
  };
}

function readNestedStationConfig(raw: unknown, stationName: string): Record<string, unknown> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw new Error(`Station "${stationName}" stationConfig must be an object.`);
  return raw;
}

function parseStationConfig(raw: Record<string, unknown>, stationName: string): StepStationConfig | undefined {
  const nested = readNestedStationConfig(raw.stationConfig, stationName);
  const onMaxRetriesExceeded = parseOnMaxRetriesExceeded(raw.onMaxRetriesExceeded ?? nested?.onMaxRetriesExceeded, stationName);
  const preCheck = parsePreCheck(raw.preCheck ?? nested?.preCheck, stationName);
  if (onMaxRetriesExceeded === undefined && preCheck === undefined) return undefined;
  const config: StepStationConfig = {};
  if (onMaxRetriesExceeded !== undefined) config.onMaxRetriesExceeded = onMaxRetriesExceeded;
  if (preCheck !== undefined) config.preCheck = preCheck;
  return config;
}

function parseStationSpec(raw: unknown, index: number, seenNames: Set<string>): ParsedStationSpec {
  if (!isRecord(raw)) throw new Error(`stations[${index}] must be an object.`);
  const name = parseUniqueStationName(raw.name, index, seenNames);
  return {
    name,
    stationKind: parseStationKind(raw, name),
    description: optionalStringField(raw.description),
    agentName: optionalTrimmedString(raw.agentName),
    agentId: optionalTrimmedString(raw.agentId),
    subLineId: firstTrimmedString(raw.subLineId, raw.subAgencyId),
    nextStations: parseNextStations(raw.nextStations, name),
    returnStation: firstTrimmedString(raw.returnStation, raw.returnStationId),
    maxRetries: parseOptionalMaxRetries(raw.maxRetries, `station "${name}"`),
    stationConfig: parseStationConfig(raw, name),
    parallelTasks: parseParallelTaskSpecs(raw.parallelTasks, name),
  };
}

function parseAgentSpecs(raw: unknown): Record<string, unknown>[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error('agents must be an array of agent definitions.');
  return raw.map((entry, idx) => {
    if (!isRecord(entry)) throw new Error(`agents[${idx}] must be an object.`);
    if (!optionalTrimmedString(entry.name)) throw new Error(`agents[${idx}] requires a non-empty name.`);
    return entry;
  });
}

function requireTrimmedField(raw: unknown, errorMessage: string): string {
  const value = optionalTrimmedString(raw);
  if (!value) throw new Error(errorMessage);
  return value;
}

function parseWorkflowScope(rawScope: unknown, projectId: string | null): { ownerProjectId: string | null; scope: LineScope } {
  if (!VALID_LINE_SCOPES.has(rawScope)) {
    throw new Error(`Invalid scope "${String(rawScope)}": expected "project" or "global".`);
  }
  if (rawScope === 'global' || !projectId) {
    return { ownerProjectId: null, scope: 'global' };
  }
  return { ownerProjectId: projectId, scope: 'project' };
}

function parseWorkflowStations(rawStations: unknown): ParsedStationSpec[] {
  if (!Array.isArray(rawStations) || rawStations.length === 0) {
    throw new Error('Line workflow requires a non-empty stations array.');
  }
  const seenNames = new Set<string>();
  return rawStations.map((entry, idx) => parseStationSpec(entry, idx, seenNames));
}

function parseOptionalTemplateName(raw: unknown): LineWorkflowTemplateName | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'string' && VALID_LINE_TEMPLATES.has(raw as LineWorkflowTemplateName)) {
    return raw as LineWorkflowTemplateName;
  }
  throw new Error(`Invalid template "${String(raw)}": expected "plan-execute-validate-review" or "execute-and-review".`);
}

function mergeTemplateAgentOverride(templateAgent: Record<string, unknown>, override: Record<string, unknown>): Record<string, unknown> {
  const overridesTools = override.toolIds !== undefined || override.toolNames !== undefined || override.tools !== undefined;
  const overridesSkills = override.skillIds !== undefined || override.skills !== undefined || override.defaultSkills !== undefined;
  const base: Record<string, unknown> = { ...templateAgent };
  if (overridesTools) {
    delete base.toolIds;
    delete base.toolNames;
    delete base.tools;
  }
  if (overridesSkills) {
    delete base.skillIds;
    delete base.skills;
    delete base.defaultSkills;
  }
  return { ...base, ...override };
}

function mergeTemplateAgents(templateAgents: readonly Record<string, unknown>[], callerAgents: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  if (callerAgents.length === 0) return [...templateAgents];
  const overridesByName = new Map<string, Record<string, unknown>>();
  for (const agent of callerAgents) {
    const key = String(agent.name).trim().toLowerCase();
    overridesByName.set(key, agent);
  }
  const matchedKeys = new Set<string>();
  const merged = templateAgents.map((templateAgent) => {
    const key = String(templateAgent.name).trim().toLowerCase();
    const override = overridesByName.get(key);
    if (!override) return templateAgent;
    matchedKeys.add(key);
    return mergeTemplateAgentOverride(templateAgent, override);
  });
  for (const agent of callerAgents) {
    const key = String(agent.name).trim().toLowerCase();
    if (!matchedKeys.has(key)) merged.push(agent);
  }
  return merged;
}

function resolveWorkflowTemplateComponents(
  raw: Record<string, unknown>,
  templateName: LineWorkflowTemplateName | undefined,
  callerAgents: Record<string, unknown>[],
): { agents: Record<string, unknown>[]; stations: ParsedStationSpec[]; entryStation?: string } {
  const explicitEntry = optionalTrimmedString(raw.entryStation);
  if (templateName && raw.stations === undefined) {
    const blueprint = buildLineWorkflowTemplate(templateName);
    return {
      agents: mergeTemplateAgents(blueprint.agents, callerAgents),
      stations: parseWorkflowStations(blueprint.stations),
      entryStation: explicitEntry ?? blueprint.entryStation,
    };
  }
  const fallbackAgents = templateName && raw.agents === undefined ? buildLineWorkflowTemplate(templateName).agents : callerAgents;
  return {
    agents: fallbackAgents,
    stations: parseWorkflowStations(raw.stations),
    entryStation: explicitEntry,
  };
}

function parseWorkflowInput(raw: Record<string, unknown>, projectId: string | null): ParsedWorkflowInput {
  const name = requireTrimmedField(raw.name, 'Line workflow requires a non-empty name.');
  const description = requireTrimmedField(raw.description, 'Line workflow requires a non-empty description.');
  const { ownerProjectId, scope } = parseWorkflowScope(raw.scope, projectId);
  const templateName = parseOptionalTemplateName(raw.template);
  const callerAgents = parseAgentSpecs(raw.agents);
  const { agents, stations, entryStation } = resolveWorkflowTemplateComponents(raw, templateName, callerAgents);
  return {
    name,
    description,
    ownerProjectId,
    scope,
    outputPath: optionalTrimmedString(raw.outputPath) ?? './output',
    reuseExisting: raw.reuseExisting !== false,
    agents,
    stations,
    entryStation,
  };
}

function globalLineDirectory(agency: Pick<AgencyEntity, 'id' | 'name'>): string {
  const slug = toDotAgentsSlug(agency.name, 80, agency.id);
  return join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.linesDir, slug);
}

function resolvePortableStepExtras(step: StepEntity): { qualityGate?: { returnStepId: string }; curationStage?: StepEntity['curationStage'] } {
  const extras: { qualityGate?: { returnStepId: string }; curationStage?: StepEntity['curationStage'] } = {};
  if (step.returnStepId) extras.qualityGate = { returnStepId: `step:${step.returnStepId}` };
  if (step.curationStage) extras.curationStage = step.curationStage;
  return extras;
}

function resolveStepMaxRetries(maxRetries: unknown): number {
  return typeof maxRetries === 'number' ? maxRetries : 3;
}

function serializePortableStep(step: StepEntity) {
  const agentId = resolveEntityRefId(step.agentId, step.agent);
  const subAgencyId = resolveEntityRefId(step.subAgencyId, step.subAgency);
  const parentId = resolveEntityRefId(step.parentId, step.parent);
  const nextStepIds = step.allowedNextStepIds ?? [];
  return {
    id: `step:${step.id}`,
    name: step.name,
    description: step.description ?? null,
    kind: step.stepKind ?? 'normal',
    agentRef: formatScopedRef('agent', agentId),
    subAgencyRef: formatScopedRef('agency', subAgencyId),
    parentId: formatScopedRef('step', parentId),
    allowedNextStepIds: nextStepIds.map((nextId) => `step:${nextId}`),
    maxRetries: resolveStepMaxRetries(step.maxRetries),
    ...resolvePortableStepExtras(step),
  };
}

function buildPortableAgencyPayload(agency: AgencyEntity, steps: readonly StepEntity[]) {
  return {
    metadata: {
      id: agency.id,
      name: agency.name,
      description: agency.description ?? '',
      version: 1 as const,
    },
    config: {
      entryStepId: formatScopedRef('step', agency.entryStepId),
      conversationProcessing: agency.conversationProcessing ?? null,
      output: {
        path: agency.outputPath ?? null,
        format: agency.outputFormat ?? OutputFormat.MD,
      },
      steps: steps.map(serializePortableStep),
    },
  };
}

/**
 * Best-effort atomic projection of a global Line (`projectId == null`) to
 * `~/.agents/lines/<slug>/line.md` using the canonical `PortableAgencyCodec`.
 */
export async function projectGlobalLineToDisk(agency: AgencyEntity, steps: readonly StepEntity[]): Promise<void> {
  try {
    const dir = globalLineDirectory(agency);
    await mkdir(dir, { recursive: true });
    const serialized = PortableAgencyCodec.serialize(buildPortableAgencyPayload(agency, steps));
    const targetPath = join(dir, 'line.md');
    const tempPath = join(dir, `.line.md.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    await writeFile(tempPath, serialized, 'utf8');
    await rename(tempPath, targetPath);
  } catch {
    // Best-effort disk projection; never break database operations if disk is read-only.
  }
}

export async function removeGlobalLineFromDisk(agency: Pick<AgencyEntity, 'id' | 'name'>): Promise<void> {
  try {
    await rm(globalLineDirectory(agency), { recursive: true, force: true });
  } catch {
    // Best-effort disk cleanup.
  }
}

async function findExistingLineInScope(deps: LineWorkflowDeps, ownerProjectId: string | null, name: string): Promise<AgencyEntity | null> {
  const candidates =
    ownerProjectId !== null
      ? await deps.queryAgencies.execute(ownerProjectId as never)
      : (await deps.queryAgencies.execute()).filter((agency) => !agency.projectId);
  const target = name.trim().toLowerCase();
  return (
    candidates.find((agency) => {
      const scopeMatches = ownerProjectId !== null ? (agency.projectId ?? ownerProjectId) === ownerProjectId : !agency.projectId;
      return scopeMatches && agency.name.trim().toLowerCase() === target;
    }) ?? null
  );
}

function resolveParallelChildIds(step: StepEntity, childIdsByParent: Map<string, string[]>): string[] {
  const indexed = childIdsByParent.get(step.id);
  if (indexed) return indexed;
  return (step.parallelChildren ?? []).map((child) => child.id);
}

function optionalParallelChildrenField(parallelChildIds: string[]): { parallelChildIds?: string[] } {
  return parallelChildIds.length > 0 ? { parallelChildIds } : {};
}

function summarizeHydratedStation(step: StepEntity, childIdsByParent: Map<string, string[]>) {
  const allowedNextStepIds = step.allowedNextStepIds ?? [];
  const stepKind = step.stepKind ?? 'normal';
  const returnStepId = step.returnStepId ?? null;
  const parallelChildIds = resolveParallelChildIds(step, childIdsByParent);
  return {
    id: step.id,
    name: step.name,
    stationKind: stepKind,
    stepKind,
    agentId: resolveEntityRefId(step.agentId, step.agent),
    subLineId: resolveEntityRefId(step.subAgencyId, step.subAgency),
    allowedNextStepIds,
    allowedNextStationIds: allowedNextStepIds,
    returnStepId,
    returnStationId: returnStepId,
    maxRetries: step.maxRetries ?? null,
    ...(step.stationConfig ? { stationConfig: step.stationConfig } : {}),
    ...optionalParallelChildrenField(parallelChildIds),
  };
}

function loadAgencySteps(deps: LineWorkflowDeps, agency: Pick<AgencyEntity, 'id' | 'steps'>): Promise<StepEntity[]> {
  const fallback = agency.steps ?? [];
  if (typeof deps.queryStepsByAgency?.execute !== 'function') return Promise.resolve(fallback);
  return deps.queryStepsByAgency.execute(agency.id).catch(() => fallback);
}

function findTerminalStepId(steps: readonly StepEntity[], matcher: (kind: string | null | undefined) => boolean): string | null {
  const found = steps.find((step) => matcher(step.stepKind));
  return found ? found.id : null;
}

function indexChildIdsByParent(steps: readonly StepEntity[]): Map<string, string[]> {
  const childIdsByParent = new Map<string, string[]>();
  for (const step of steps) {
    const parentId = resolveEntityRefId(step.parentId, step.parent);
    if (!parentId) continue;
    const list = childIdsByParent.get(parentId) ?? [];
    list.push(step.id);
    childIdsByParent.set(parentId, list);
  }
  return childIdsByParent;
}

function isTopLevelWorkStep(step: StepEntity): boolean {
  if (isFinalStepKind(step.stepKind) || isFailStepKind(step.stepKind)) return false;
  return !resolveEntityRefId(step.parentId, step.parent);
}

function collectReusedAgents(steps: readonly StepEntity[]): Array<{ id: string; name: string | null; action: 'reused' }> {
  const seenAgents = new Map<string, { id: string; name: string | null; action: 'reused' }>();
  for (const step of steps) {
    const agentId = resolveEntityRefId(step.agentId, step.agent);
    if (!agentId || seenAgents.has(agentId)) continue;
    seenAgents.set(agentId, { id: agentId, name: resolveEntityName(step.agent), action: 'reused' });
  }
  return [...seenAgents.values()];
}

function buildCreateTaskNextStep(lineId: string): string {
  return `Execute this Line now via execute_tools({ name: "create_task", args: { lineId: "${lineId}", title: "<short task title>", input: "<complete task brief>" } }). Do not implement directly after creating or selecting a Line.`;
}

function normalizeLineLookupKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function matchWorkflowLine(agencies: readonly AgencyEntity[], trimmed: string): AgencyEntity | undefined {
  const lowered = trimmed.toLowerCase();
  const normalizedTarget = normalizeLineLookupKey(trimmed);
  return (
    agencies.find((agency) => agency.id === trimmed) ??
    agencies.find((agency) => agency.name.trim() === trimmed) ??
    agencies.find((agency) => agency.name.trim().toLowerCase() === lowered) ??
    agencies.find((agency) => normalizeLineLookupKey(agency.name) === normalizedTarget)
  );
}

async function findWorkflowLineInScopes(deps: LineWorkflowDeps, ownerProjectId: string | null, trimmed: string): Promise<AgencyEntity | undefined> {
  const projectLines = ownerProjectId ? await deps.queryAgencies.execute(ownerProjectId as never) : [];
  const projectMatch = matchWorkflowLine(projectLines, trimmed);
  if (projectMatch) return projectMatch;
  const globalLines = (await deps.queryAgencies.execute()).filter((agency) => !agency.projectId);
  return matchWorkflowLine(globalLines, trimmed);
}

async function resolveWorkflowSubLineId(
  deps: LineWorkflowDeps,
  subLineId: string | undefined,
  ownerProjectId: string | null,
  stationName: string,
): Promise<string | undefined> {
  const trimmed = optionalTrimmedString(subLineId);
  if (!trimmed) return undefined;
  if (UUID_PATTERN.test(trimmed) || typeof deps.queryAgencies?.execute !== 'function') return trimmed;
  const matched = await findWorkflowLineInScopes(deps, ownerProjectId, trimmed);
  if (matched) return matched.id;
  throw new Error(`Station "${stationName}" references unknown subLineId "${trimmed}".`);
}

async function buildReusedWorkflowResult(deps: LineWorkflowDeps, existing: AgencyEntity, scope: LineScope) {
  const allSteps = await loadAgencySteps(deps, existing);
  const childIdsByParent = indexChildIdsByParent(allSteps);
  const workSteps = allSteps.filter(isTopLevelWorkStep);

  return {
    success: true,
    entity: 'line_workflow' as const,
    action: 'reused' as const,
    id: existing.id,
    lineId: existing.id,
    name: existing.name,
    scope,
    entryStationId: existing.entryStepId ?? null,
    completedStationId: findTerminalStepId(allSteps, isFinalStepKind),
    failedStationId: findTerminalStepId(allSteps, isFailStepKind),
    agents: collectReusedAgents(allSteps),
    stations: workSteps.map((step) => summarizeHydratedStation(step, childIdsByParent)),
    nextStep: buildCreateTaskNextStep(existing.id),
  };
}

function normalizeRoleTokens(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

function matchesRolePattern(value: string | undefined, pattern: RegExp): boolean {
  return Boolean(value && pattern.test(normalizeRoleTokens(value)));
}

function collectQualityGateOnlyAgentNames(stations: readonly ParsedStationSpec[]): Set<string> {
  const gateNames = new Set<string>();
  const normalNames = new Set<string>();
  for (const station of stations) {
    const key = station.agentName?.trim().toLowerCase();
    if (key) {
      if (station.stationKind === 'quality_gate') gateNames.add(key);
      else normalNames.add(key);
    }
    for (const branch of station.parallelTasks ?? []) {
      const branchKey = branch.agentName?.trim().toLowerCase();
      if (branchKey) normalNames.add(branchKey);
    }
  }
  return new Set([...gateNames].filter((name) => !normalNames.has(name)));
}

function matchesAnyRolePattern(values: readonly (string | undefined)[], pattern: RegExp): boolean {
  return values.some((value) => matchesRolePattern(value, pattern));
}

function collectStationRoleMatch(station: ParsedStationSpec, pattern: RegExp, names: Set<string>): void {
  const key = station.agentName?.trim().toLowerCase();
  if (!key || station.stationKind === 'quality_gate') return;
  if (matchesAnyRolePattern([station.agentName, station.name], pattern)) names.add(key);
}

function collectParallelRoleMatches(station: ParsedStationSpec, pattern: RegExp, names: Set<string>): void {
  for (const branch of station.parallelTasks ?? []) {
    const branchKey = branch.agentName?.trim().toLowerCase();
    if (branchKey && matchesAnyRolePattern([branch.agentName, branch.name, station.name], pattern)) {
      names.add(branchKey);
    }
  }
}

function collectRoleMatchedAgentNames(stations: readonly ParsedStationSpec[], pattern: RegExp): Set<string> {
  const names = new Set<string>();
  for (const station of stations) {
    collectStationRoleMatch(station, pattern, names);
    collectParallelRoleMatches(station, pattern, names);
  }
  return names;
}

function defaultField<T>(spec: Record<string, unknown>, key: string, fallback: T): Record<string, T> {
  return spec[key] === undefined ? { [key]: fallback } : {};
}

function selectDefaultStationSkillName(isQualityGateOnly: boolean, isPlanner: boolean, isValidator: boolean): string {
  if (isQualityGateOnly) return LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME;
  if (isPlanner) return LILKA_STATION_PLANNER_SKILL_NAME;
  if (isValidator) return LILKA_STATION_VALIDATOR_SKILL_NAME;
  return LILKA_STATION_IMPLEMENTER_SKILL_NAME;
}

function resolveDefaultStationSkills(
  spec: Record<string, unknown>,
  isQualityGateOnly: boolean,
  isPlanner: boolean,
  isValidator: boolean,
): Record<string, string[]> {
  if (spec.skills !== undefined || spec.skillIds !== undefined || spec.defaultSkills !== undefined) return {};
  return { defaultSkills: [selectDefaultStationSkillName(isQualityGateOnly, isPlanner, isValidator)] };
}

export function applyStationAgentDefaults(
  spec: Record<string, unknown>,
  qualityGateOnlyAgentNames: ReadonlySet<string>,
  plannerAgentNames: ReadonlySet<string> = new Set(),
  validatorAgentNames: ReadonlySet<string> = new Set(),
): Record<string, unknown> {
  const rawName = typeof spec.name === 'string' ? spec.name.trim() : '';
  const nameKey = rawName.toLowerCase();
  const isQualityGateOnly = qualityGateOnlyAgentNames.has(nameKey);
  const isPlanner = !isQualityGateOnly && (plannerAgentNames.has(nameKey) || matchesRolePattern(rawName, PLANNER_ROLE_PATTERN));
  const isValidator = !isQualityGateOnly && !isPlanner && (validatorAgentNames.has(nameKey) || matchesRolePattern(rawName, VALIDATOR_ROLE_PATTERN));
  return {
    ...spec,
    ...defaultField(spec, 'injectUserMemory', false),
    ...defaultField(spec, 'generativeUiEnabled', false),
    ...defaultField(spec, 'toolUseMode', 'tool_names'),
    ...resolveDefaultStationSkills(spec, isQualityGateOnly, isPlanner, isValidator),
  };
}

async function ensureWorkflowAgents(
  deps: LineWorkflowDeps,
  specs: readonly Record<string, unknown>[],
  stations: readonly ParsedStationSpec[],
  ownerProjectId: string | null,
  callerAgentId: string | null,
): Promise<{ list: EnsuredWorkflowAgent[]; byName: Map<string, EnsuredWorkflowAgent>; byId: Map<string, EnsuredWorkflowAgent> }> {
  const qualityGateOnlyAgentNames = collectQualityGateOnlyAgentNames(stations);
  const plannerAgentNames = collectRoleMatchedAgentNames(stations, PLANNER_ROLE_PATTERN);
  const validatorAgentNames = collectRoleMatchedAgentNames(stations, VALIDATOR_ROLE_PATTERN);
  const list: EnsuredWorkflowAgent[] = [];
  const byName = new Map<string, EnsuredWorkflowAgent>();
  const byId = new Map<string, EnsuredWorkflowAgent>();
  for (const spec of specs) {
    const ensured = await deps.ensureAgent(
      applyStationAgentDefaults(spec, qualityGateOnlyAgentNames, plannerAgentNames, validatorAgentNames),
      ownerProjectId,
      callerAgentId,
    );
    list.push(ensured);
    byName.set(ensured.name.trim().toLowerCase(), ensured);
    byId.set(ensured.id, ensured);
  }
  return { list, byName, byId };
}

function fetchAgentById(deps: LineWorkflowDeps, catalogAgents: readonly AgentEntity[], agentId: string): Promise<AgentEntity | null> {
  const fromCatalog = catalogAgents.find((candidate) => candidate.id === agentId);
  if (fromCatalog) return Promise.resolve(fromCatalog);
  if (typeof deps.queryAgentById?.execute !== 'function') return Promise.resolve(null);
  return deps.queryAgentById.execute(agentId as never).catch(() => null);
}

function assertAgentInTargetScope(agent: AgentEntity, agentId: string, contextLabel: string, ownerProjectId: string | null): void {
  if (!agent.scopeProjectId || agent.scopeProjectId === ownerProjectId) return;
  const targetLabel = ownerProjectId ? 'project' : 'global';
  throw new Error(`Agent "${agentId}" on ${contextLabel} does not belong to the target ${targetLabel} scope.`);
}

async function resolveAgentById(agentId: string, ctx: AgentLookupContext): Promise<string> {
  if (ctx.ensured.byId.has(agentId)) return agentId;
  const agent = await fetchAgentById(ctx.deps, ctx.catalogAgents, agentId);
  if (!agent) throw new Error(`${ctx.contextLabel} references unknown agentId "${agentId}".`);
  assertAgentInTargetScope(agent, agentId, ctx.contextLabel, ctx.ownerProjectId);
  return agent.id;
}

function findCatalogAgentByName(catalogAgents: readonly AgentEntity[], lowerName: string, ownerProjectId: string | null): AgentEntity | undefined {
  const matchesName = (agent: AgentEntity) => agent.name.trim().toLowerCase() === lowerName;
  if (ownerProjectId) {
    const projectMatch = catalogAgents.find((agent) => agent.scopeProjectId === ownerProjectId && matchesName(agent));
    if (projectMatch) return projectMatch;
  }
  return catalogAgents.find((agent) => !agent.scopeProjectId && matchesName(agent));
}

function resolveAgentByName(agentName: string, ctx: AgentLookupContext): string {
  const lower = agentName.trim().toLowerCase();
  const createdMatch = ctx.ensured.byName.get(lower);
  if (createdMatch) return createdMatch.id;
  const scopedMatch = findCatalogAgentByName(ctx.catalogAgents, lower, ctx.ownerProjectId);
  if (!scopedMatch) {
    throw new Error(`${ctx.contextLabel} references unknown agent "${agentName}". Declare it in "agents" or pass an existing agent name/ID.`);
  }
  return scopedMatch.id;
}

function resolveAgentId(params: AgentLookupContext & { agentId?: string; agentName?: string }): Promise<string | undefined> {
  if (params.agentId) return resolveAgentById(params.agentId, params);
  if (params.agentName) return Promise.resolve(resolveAgentByName(params.agentName, params));
  return Promise.resolve(undefined);
}

async function resolveParallelBranchTask(branch: ParsedParallelTaskSpec, stationName: string, ctx: StationCreationContext): Promise<ResolvedParallelTask> {
  const branchAgentId = await resolveAgentId({
    deps: ctx.deps,
    agentId: branch.agentId,
    agentName: branch.agentName,
    contextLabel: `parallel branch "${branch.name}" of station "${stationName}"`,
    ensured: ctx.ensured,
    catalogAgents: ctx.catalogAgents,
    ownerProjectId: ctx.ownerProjectId,
  });
  if (!branchAgentId) throw new Error(`Parallel branch "${branch.name}" requires a valid agent.`);
  const task: ResolvedParallelTask = {
    name: branch.name,
    description: branch.description,
    agentId: branchAgentId,
  };
  if (branch.maxRetries !== undefined) task.maxRetries = branch.maxRetries;
  return task;
}

async function reloadParallelChildIds(deps: LineWorkflowDeps, parentStepId: string): Promise<string[]> {
  if (typeof deps.queryStep?.execute !== 'function') return [];
  const reloaded = await deps.queryStep.execute(parentStepId).catch(() => null);
  const children = reloaded?.parallelChildren ?? [];
  return children.map((child) => child.id);
}

async function createParallelWorkflowStation(
  spec: ParsedStationSpec,
  branches: readonly ParsedParallelTaskSpec[],
  ctx: StationCreationContext,
): Promise<CreatedStationRecord> {
  const resolvedTasks: ResolvedParallelTask[] = [];
  for (const branch of branches) {
    resolvedTasks.push(await resolveParallelBranchTask(branch, spec.name, ctx));
  }
  const createPayload: Record<string, unknown> = { agencyId: ctx.agencyId, name: spec.name };
  if (spec.description !== undefined) createPayload.description = spec.description;
  if (spec.stationConfig !== undefined) createPayload.stationConfig = spec.stationConfig;
  const parent = await ctx.deps.createStep.execute(createPayload);
  await ctx.deps.updateStep.execute({ id: parent.id, parallelTasks: resolvedTasks });
  const parallelChildIds = await reloadParallelChildIds(ctx.deps, parent.id);
  return {
    id: parent.id,
    name: parent.name,
    stepKind: 'normal',
    agentId: null,
    subAgencyId: null,
    maxRetries: parent.maxRetries ?? null,
    stationConfig: spec.stationConfig ?? parent.stationConfig ?? null,
    parallelChildIds,
    allowedNextStepIds: [],
    returnStepId: null,
    spec,
  };
}

function resolveDefaultStationMaxRetries(spec: ParsedStationSpec): number | undefined {
  if (spec.maxRetries !== undefined) return spec.maxRetries;
  return spec.stationKind === 'quality_gate' ? 3 : undefined;
}

function buildSingleStationPayload(
  agencyId: string,
  spec: ParsedStationSpec,
  resolvedAgentId: string | undefined,
  resolvedSubLineId: string | undefined,
  maxRetries: number | undefined,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    agencyId,
    name: spec.name,
    stepKind: spec.stationKind,
  };
  if (spec.description !== undefined) payload.description = spec.description;
  if (resolvedAgentId) payload.agentId = resolvedAgentId;
  if (resolvedSubLineId) payload.subAgencyId = resolvedSubLineId;
  if (maxRetries !== undefined) payload.maxRetries = maxRetries;
  if (spec.stationConfig !== undefined) payload.stationConfig = spec.stationConfig;
  return payload;
}

function buildSingleStationRecord(
  step: StepEntity,
  spec: ParsedStationSpec,
  resolvedAgentId: string | undefined,
  resolvedSubLineId: string | undefined,
  maxRetries: number | undefined,
): CreatedStationRecord {
  return {
    id: step.id,
    name: step.name,
    stepKind: spec.stationKind,
    agentId: firstDefinedOrNull(resolvedAgentId, step.agentId),
    subAgencyId: firstDefinedOrNull(resolvedSubLineId, step.subAgencyId),
    maxRetries: firstDefinedOrNull(maxRetries, step.maxRetries),
    stationConfig: spec.stationConfig ?? step.stationConfig ?? null,
    parallelChildIds: [],
    allowedNextStepIds: [],
    returnStepId: null,
    spec,
  };
}

async function createSingleWorkflowStation(spec: ParsedStationSpec, ctx: StationCreationContext): Promise<CreatedStationRecord> {
  const resolvedAgentId =
    spec.stationKind === 'human_gate'
      ? undefined
      : await resolveAgentId({
          deps: ctx.deps,
          agentId: spec.agentId,
          agentName: spec.agentName,
          contextLabel: `station "${spec.name}"`,
          ensured: ctx.ensured,
          catalogAgents: ctx.catalogAgents,
          ownerProjectId: ctx.ownerProjectId,
        });
  const resolvedSubLineId =
    spec.stationKind === 'human_gate' ? undefined : await resolveWorkflowSubLineId(ctx.deps, spec.subLineId, ctx.ownerProjectId, spec.name);
  const maxRetries = resolveDefaultStationMaxRetries(spec);
  const step = await ctx.deps.createStep.execute(buildSingleStationPayload(ctx.agencyId, spec, resolvedAgentId, resolvedSubLineId, maxRetries));
  return buildSingleStationRecord(step, spec, resolvedAgentId, resolvedSubLineId, maxRetries);
}

async function createWorkflowStations(params: StationCreationContext & { specs: readonly ParsedStationSpec[] }): Promise<CreatedStationRecord[]> {
  const created: CreatedStationRecord[] = [];
  for (const spec of params.specs) {
    const record = spec.parallelTasks ? await createParallelWorkflowStation(spec, spec.parallelTasks, params) : await createSingleWorkflowStation(spec, params);
    created.push(record);
  }
  return created;
}

function resolveTerminalAlias(lower: string, lineName: string, lookup: StationReferenceLookup): string | null {
  const kind = TERMINAL_STATION_ALIASES.get(lower);
  if (!kind) return null;
  const stationId = kind === 'completed' ? lookup.completedStationId : lookup.failedStationId;
  if (!stationId) throw new Error(`Line "${lineName}" has no ${kind} terminal station.`);
  return stationId;
}

function findDirectStationId(trimmed: string, lower: string, lookup: StationReferenceLookup): string | null {
  const direct = lookup.byName.get(lower) ?? lookup.byId.get(trimmed);
  if (direct) return direct.id;
  if (trimmed === lookup.completedStationId || trimmed === lookup.failedStationId) return trimmed;
  return null;
}

function resolveStationReference(ref: string, label: string, lineName: string, lookup: StationReferenceLookup): string {
  const trimmed = ref.trim();
  const lower = trimmed.toLowerCase();
  const resolved = resolveTerminalAlias(lower, lineName, lookup) ?? findDirectStationId(trimmed, lower, lookup);
  if (resolved) return resolved;
  throw new Error(`Invalid ${label} reference "${ref}" in line "${lineName}": no matching station found.`);
}

function resolveStationReturnStepId(
  current: CreatedStationRecord,
  previous: CreatedStationRecord | undefined,
  lineName: string,
  lookup: StationReferenceLookup,
): string | null {
  if (current.spec.returnStation) {
    const resolved = resolveStationReference(current.spec.returnStation, 'returnStation', lineName, lookup);
    if (resolved === current.id) {
      throw new Error(`Station "${current.name}" cannot use itself as returnStation.`);
    }
    if (resolved === lookup.completedStationId || resolved === lookup.failedStationId) {
      throw new Error(`Station "${current.name}" cannot use a terminal station as returnStation.`);
    }
    return resolved;
  }
  return current.stepKind === 'quality_gate' && previous ? previous.id : null;
}

function resolveDefaultNextStepIds(passTarget: string | null): string[] {
  return passTarget ? [passTarget] : [];
}

function normalizeQualityGateNextStepIds(station: CreatedStationRecord, candidates: string[], returnStepId: string | null): string[] {
  const deduped = [...new Set(candidates)];
  const forward = returnStepId ? deduped.filter((id) => id !== returnStepId) : deduped;
  if (forward.length !== 1) {
    throw new Error(
      `Quality gate station "${station.name}" must have exactly one forward nextStation (e.g. ["completed"]), plus optional returnStation for rejection loops; received ${forward.length}.`,
    );
  }
  if (forward[0] === station.id) {
    throw new Error(`Quality gate station "${station.name}" cannot target itself in nextStations.`);
  }
  return forward;
}

function resolveStationAllowedNextIds(
  current: CreatedStationRecord,
  nextStation: CreatedStationRecord | undefined,
  returnStepId: string | null,
  lineName: string,
  lookup: StationReferenceLookup,
): string[] {
  const resolved =
    current.spec.nextStations !== undefined
      ? [...new Set(current.spec.nextStations.map((ref) => resolveStationReference(ref, 'nextStations', lineName, lookup)))]
      : resolveDefaultNextStepIds(nextStation ? nextStation.id : lookup.completedStationId);
  return current.stepKind === 'quality_gate' ? normalizeQualityGateNextStepIds(current, resolved, returnStepId) : resolved;
}

async function persistStationWiring(
  deps: LineWorkflowDeps,
  station: CreatedStationRecord,
  allowedNextStepIds: string[],
  returnStepId: string | null,
): Promise<void> {
  if (allowedNextStepIds.length === 0 && returnStepId === null) return;
  const payload: Record<string, unknown> = { id: station.id, allowedNextStepIds };
  if (returnStepId !== null) payload.returnStepId = returnStepId;
  await deps.updateStep.execute(payload);
}

async function wireWorkflowStations(params: {
  deps: LineWorkflowDeps;
  lineName: string;
  stations: CreatedStationRecord[];
  completedStationId: string | null;
  failedStationId: string | null;
}): Promise<{ byName: Map<string, CreatedStationRecord>; byId: Map<string, CreatedStationRecord> }> {
  const { deps, lineName, stations, completedStationId, failedStationId } = params;
  const byName = new Map(stations.map((station) => [station.name.trim().toLowerCase(), station]));
  const byId = new Map(stations.map((station) => [station.id, station]));
  const lookup: StationReferenceLookup = { byName, byId, completedStationId, failedStationId };

  const wiringPlan = stations.map((current, index) => {
    const returnStepId = resolveStationReturnStepId(current, stations[index - 1], lineName, lookup);
    const allowedNextStepIds = resolveStationAllowedNextIds(current, stations[index + 1], returnStepId, lineName, lookup);
    return { station: current, allowedNextStepIds, returnStepId };
  });

  for (const entry of wiringPlan) {
    entry.station.allowedNextStepIds = entry.allowedNextStepIds;
    entry.station.returnStepId = entry.returnStepId;
    await persistStationWiring(deps, entry.station, entry.allowedNextStepIds, entry.returnStepId);
  }

  return { byName, byId };
}

export async function createLineWorkflow(
  deps: LineWorkflowDeps,
  projectId: string | null,
  rawInput: Record<string, unknown>,
  callerAgentId: string | null = null,
): Promise<Record<string, unknown>> {
  const parsed = parseWorkflowInput(rawInput, projectId);

  if (parsed.reuseExisting) {
    const existing = await findExistingLineInScope(deps, parsed.ownerProjectId, parsed.name);
    if (existing) {
      return buildReusedWorkflowResult(deps, existing, parsed.scope);
    }
  }

  const ensured = await ensureWorkflowAgents(deps, parsed.agents, parsed.stations, parsed.ownerProjectId, callerAgentId);
  const catalogAgents = typeof deps.queryAgents?.execute === 'function' ? await deps.queryAgents.execute().catch(() => []) : [];

  const agency = await deps.createAgency.execute({
    name: parsed.name,
    description: parsed.description,
    projectId: parsed.ownerProjectId as never,
    outputPath: parsed.outputPath,
    outputFormat: OutputFormat.MD,
  });

  try {
    const initialSteps = typeof deps.queryStepsByAgency?.execute === 'function' ? await deps.queryStepsByAgency.execute(agency.id).catch(() => []) : [];
    const completedStationId = initialSteps.find((step) => isFinalStepKind(step.stepKind))?.id ?? null;
    const failedStationId = initialSteps.find((step) => isFailStepKind(step.stepKind))?.id ?? null;

    const createdStations = await createWorkflowStations({
      deps,
      agencyId: agency.id,
      specs: parsed.stations,
      ensured,
      catalogAgents,
      ownerProjectId: parsed.ownerProjectId,
    });

    const { byName, byId } = await wireWorkflowStations({
      deps,
      lineName: parsed.name,
      stations: createdStations,
      completedStationId,
      failedStationId,
    });

    const entryRef = parsed.entryStation ?? createdStations[0].name;
    const entryStationId = resolveStationReference(entryRef, 'entryStation', parsed.name, {
      byName,
      byId,
      completedStationId,
      failedStationId,
    });
    const updatedAgency = await deps.updateAgency.execute(agency.id as never, { entryStepId: entryStationId });

    if (parsed.ownerProjectId === null) {
      await deps.syncGlobalLine({ ...agency, ...updatedAgency, entryStepId: entryStationId as never, projectId: null });
    }

    return {
      success: true,
      entity: 'line_workflow',
      action: 'created',
      id: agency.id,
      lineId: agency.id,
      name: agency.name,
      scope: parsed.scope,
      entryStationId,
      completedStationId,
      failedStationId,
      agents: ensured.list,
      stations: createdStations.map((station) => ({
        id: station.id,
        name: station.name,
        stationKind: station.stepKind,
        stepKind: station.stepKind,
        agentId: station.agentId,
        subLineId: station.subAgencyId,
        allowedNextStepIds: station.allowedNextStepIds,
        allowedNextStationIds: station.allowedNextStepIds,
        returnStepId: station.returnStepId,
        returnStationId: station.returnStepId,
        maxRetries: station.maxRetries,
        ...(station.stationConfig ? { stationConfig: station.stationConfig } : {}),
        ...(station.parallelChildIds.length > 0 ? { parallelChildIds: station.parallelChildIds } : {}),
      })),
      nextStep: buildCreateTaskNextStep(agency.id),
    };
  } catch (error) {
    await deps.deleteAgency.execute(agency.id as never).catch(() => undefined);
    throw error;
  }
}
