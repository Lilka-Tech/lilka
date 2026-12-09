import { randomUUID } from 'node:crypto';
import type { ActionFailurePolicy, HookActionConfig, HookCondition, HookEventName } from '@/server/shared/hooks';
import {
  type DotAgentsHookAction,
  type DotAgentsHookDocument,
  type DotAgentsHookFailurePolicy,
  type DotAgentsHookStep,
  serializeHookYaml,
} from './dotagents-schemas';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export interface PortableHookActionRecord {
  id: string;
  enabled: boolean;
  order: number;
  parallel: boolean;
  condition: HookCondition | null;
  config: HookActionConfig;
  failurePolicy: ActionFailurePolicy;
}

export interface PortableHookDefinitionRecord {
  id: string;
  ownerType: 'user' | 'project' | 'agent';
  ownerId: string;
  event: HookEventName;
  resolution: 'compose' | 'override';
  enabled: boolean;
  order: number;
  condition: HookCondition | null;
  migrationSource?: { kind: string; id: string } | null;
  actions: PortableHookActionRecord[];
}

export type HookReferenceKind = 'agent' | 'agency' | 'tool' | 'mcp' | 'script' | 'retrieval' | 'transform' | 'model';
export type HookReferenceResolver = (kind: HookReferenceKind, value: string) => string;
export type HookReferenceDescriber = (kind: HookReferenceKind, id: string) => string;

const identityRef: HookReferenceDescriber = (_kind, id) => id;
const identityResolve: HookReferenceResolver = (_kind, value) => value;

function refString(kind: string, value: string): string {
  return `${kind}:${value}`;
}

function splitRef(value: string, expected: string): string {
  const separator = value.indexOf(':');
  if (separator < 0) return value;
  const kind = value.slice(0, separator);
  if (kind !== expected) throw new Error(`Expected ${expected} reference, received ${kind}`);
  return value.slice(separator + 1);
}

function stepName(action: PortableHookActionRecord, index: number): string {
  const configured = action.config as { name?: unknown };
  return typeof configured.name === 'string' && configured.name.trim() ? configured.name.trim() : `${action.config.kind}-${index + 1}`;
}

function toPortableAction(action: PortableHookActionRecord, describe: HookReferenceDescriber): DotAgentsHookAction {
  const config = action.config;
  switch (config.kind) {
    case 'agent':
      return {
        kind: 'agent',
        agent: refString('agent', describe('agent', config.agent.id)),
        input: config.inputTemplate,
        ...(config.model ? { model: refString('model', describe('model', config.model.id)) } : {}),
        ...(config.engineSource ? { engine_source: config.engineSource } : {}),
        ...(config.memoryScope ? { memory_scope: config.memoryScope } : {}),
        timeout_ms: config.timeoutMs,
      };
    case 'agency':
      return {
        kind: 'agency',
        agency: refString('agency', describe('agency', config.agency.id)),
        input: config.inputTemplate,
        await_result: config.awaitResult,
        ...(config.memoryScope ? { memory_scope: config.memoryScope } : {}),
        timeout_ms: config.timeoutMs,
      };
    case 'command':
      return {
        kind: 'command',
        argv: config.argv,
        cwd: config.cwd,
        timeout_ms: config.timeoutMs,
        output_limit: config.outputLimit,
        input: config.inputTemplate,
      };
    case 'script':
      return {
        kind: 'script',
        script: refString('script', describe('script', config.script.id)),
        args: config.args,
        timeout_ms: config.timeoutMs,
        output_limit: config.outputLimit,
      };
    case 'tool':
      return { kind: 'tool', tool: refString('tool', describe('tool', config.tool.id)), input: config.inputTemplate };
    case 'mcp':
      return { kind: 'mcp', server: refString('mcp', describe('mcp', config.server.id)), tool: config.toolName, input: config.inputTemplate };
    case 'retrieval':
      return { kind: 'retrieval', source: refString('retrieval', describe('retrieval', config.source.id)), query: config.queryTemplate, limit: config.limit };
    case 'transform':
      return { kind: 'transform', transform: refString('transform', describe('transform', config.transform.id)), config: config.config };
  }
}

function toPortableFailure(action: PortableHookActionRecord, actions: PortableHookActionRecord[]): DotAgentsHookFailurePolicy {
  const policy = action.failurePolicy;
  if (policy.kind === 'retry') return { kind: 'retry', max_attempts: policy.maxAttempts, delay_ms: policy.delayMs };
  if (policy.kind === 'fallback') {
    const target = actions.findIndex((item) => item.id === policy.actionId);
    if (target < 0) return { kind: 'stop' };
    return { kind: 'fallback', step: stepName(actions[target], target) };
  }
  return { kind: policy.kind };
}

export function portableHookName(definition: Pick<PortableHookDefinitionRecord, 'event' | 'id' | 'migrationSource'>): string {
  if (definition.migrationSource?.kind === 'dotagents-hook') {
    const basename = definition.migrationSource.id.split('/').pop() ?? definition.migrationSource.id;
    return basename.replace(/\.ya?ml$/i, '');
  }
  return `${definition.event}-${definition.id.replaceAll('-', '').slice(0, 8)}`;
}

export function hookToPortableDocument(
  definition: PortableHookDefinitionRecord,
  options: { name?: string; agentName?: string; describeReference?: HookReferenceDescriber } = {},
): DotAgentsHookDocument {
  const describe = options.describeReference ?? identityRef;
  const ordered = definition.actions.slice().sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
  const steps: DotAgentsHookStep[] = ordered.map((action, index) => ({
    name: stepName(action, index),
    enabled: action.enabled,
    parallel: action.parallel,
    ...(action.condition ? { condition: action.condition } : {}),
    on_failure: toPortableFailure(action, ordered),
    action: toPortableAction(action, describe),
  }));
  const revision = (definition as { revision?: unknown }).revision;
  return {
    schema: 1,
    name: options.name ?? portableHookName(definition),
    description: '',
    // The YAML owns the revision so file-backed mutations keep concurrency.
    ...(typeof revision === 'number' && revision > 0 ? ({ revision } as never) : {}),
    event: definition.event,
    scope: definition.ownerType === 'user' ? 'user' : definition.ownerType === 'agent' ? 'agent' : 'project',
    ...(definition.ownerType === 'agent' && options.agentName ? { agent: options.agentName } : {}),
    resolution: definition.resolution,
    enabled: definition.enabled,
    order: definition.order,
    ...(definition.condition ? { condition: definition.condition } : {}),
    steps,
  };
}

export function hookToPortableYaml(
  definition: PortableHookDefinitionRecord,
  options: { name?: string; agentName?: string; describeReference?: HookReferenceDescriber; existingSource?: string | null } = {},
): string {
  return serializeHookYaml(hookToPortableDocument(definition, options), options.existingSource);
}

export interface PortableHookDraftAction {
  id: string;
  enabled: boolean;
  order: number;
  parallel: boolean;
  condition: HookCondition | null;
  config: HookActionConfig;
  failurePolicy: ActionFailurePolicy;
}

export interface ParsedPortableHook {
  name: string;
  event: HookEventName;
  resolution: 'compose' | 'override';
  enabled: boolean;
  order: number;
  condition: HookCondition | null;
  actions: PortableHookDraftAction[];
}

function fromPortableAction(
  action: DotAgentsHookAction,
  resolve: HookReferenceResolver,
  id: string,
  order: number,
  condition: HookCondition | null,
): HookActionConfig {
  const common = { id, enabled: true, order, condition };
  switch (action.kind) {
    case 'agent':
      return {
        ...common,
        kind: 'agent',
        agent: { type: 'agent', id: resolve('agent', splitRef(action.agent, 'agent')) },
        inputTemplate: action.input,
        ...(action.model ? { model: { type: 'model' as const, id: resolve('model', splitRef(action.model, 'model')) } } : {}),
        ...(action.engine_source ? { engineSource: action.engine_source } : {}),
        ...(action.memory_scope ? { memoryScope: action.memory_scope } : {}),
        timeoutMs: action.timeout_ms,
      };
    case 'agency':
      return {
        ...common,
        kind: 'agency',
        agency: { type: 'agency', id: resolve('agency', splitRef(action.agency, 'agency')) },
        inputTemplate: action.input,
        awaitResult: action.await_result,
        ...(action.memory_scope ? { memoryScope: action.memory_scope } : {}),
        timeoutMs: action.timeout_ms,
      };
    case 'command':
      return {
        ...common,
        kind: 'command',
        argv: action.argv,
        cwd: action.cwd,
        timeoutMs: action.timeout_ms,
        outputLimit: action.output_limit,
        inputTemplate: action.input,
      };
    case 'script':
      return {
        ...common,
        kind: 'script',
        script: { type: 'script', id: resolve('script', splitRef(action.script, 'script')) },
        args: action.args,
        timeoutMs: action.timeout_ms,
        outputLimit: action.output_limit,
      };
    case 'tool':
      return {
        ...common,
        kind: 'tool',
        tool: { type: 'tool', id: resolve('tool', splitRef(action.tool, 'tool')) },
        inputTemplate: action.input,
      };
    case 'mcp':
      return {
        ...common,
        kind: 'mcp',
        server: { type: 'mcp', id: resolve('mcp', splitRef(action.server, 'mcp')) },
        toolName: action.tool,
        inputTemplate: action.input,
      };
    case 'retrieval':
      return {
        ...common,
        kind: 'retrieval',
        source: { type: 'retrieval', id: resolve('retrieval', splitRef(action.source, 'retrieval')) },
        queryTemplate: action.query,
        limit: action.limit,
      };
    case 'transform':
      return {
        ...common,
        kind: 'transform',
        transform: { type: 'transform', id: resolve('transform', splitRef(action.transform, 'transform')) },
        config: action.config,
      };
  }
}

function fromPortableFailure(policy: DotAgentsHookFailurePolicy): ActionFailurePolicy {
  if (policy.kind === 'retry') return { kind: 'retry', maxAttempts: policy.max_attempts, delayMs: policy.delay_ms };
  // Fallback is resolved in a second pass once every action id exists.
  if (policy.kind === 'fallback') return { kind: 'stop' };
  return { kind: policy.kind };
}

export function portableDocumentToDraft(document: DotAgentsHookDocument, options: { resolveReference?: HookReferenceResolver } = {}): ParsedPortableHook {
  const resolve = options.resolveReference ?? identityResolve;
  const actions: PortableHookDraftAction[] = document.steps.map((step, index) => {
    const id = randomUUID();
    return {
      id,
      enabled: step.enabled,
      order: index,
      parallel: step.parallel,
      condition: step.condition ?? null,
      config: fromPortableAction(step.action, resolve, id, index, step.condition ?? null),
      failurePolicy: { kind: 'continue' },
    };
  });
  const stepNames = document.steps.map((step, index) => step.name ?? `${step.action.kind}-${index + 1}`);
  // Resolve fallback by portable step name after every action id exists.
  document.steps.forEach((step, index) => {
    if (step.on_failure.kind !== 'fallback') {
      actions[index].failurePolicy = fromPortableFailure(step.on_failure);
      return;
    }
    const targetIndex = stepNames.indexOf(step.on_failure.step);
    actions[index].failurePolicy = targetIndex >= 0 ? { kind: 'fallback', actionId: actions[targetIndex].id } : { kind: 'stop' };
  });
  return {
    name: document.name,
    event: document.event,
    resolution: document.resolution,
    enabled: document.enabled,
    order: document.order,
    condition: document.condition ?? null,
    actions,
  };
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
