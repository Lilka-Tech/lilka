import { createHash } from 'node:crypto';
import type { ActionFailurePolicy, HookActionConfig, HookCondition, HookEventName } from '@/server/shared/hooks';
import type { HookDecisionPrelude } from '@/server/shared/hooks/hook-decision-prelude.schema';

type OwnerType = 'user' | 'project' | 'agent';
type Metadata = Record<string, unknown>;

export interface HookPlanAction {
  id: string;
  enabled: boolean;
  order: number;
  parallel?: boolean;
  revision: number;
  condition: HookCondition | null;
  config: HookActionConfig | Record<string, unknown>;
  failurePolicy: ActionFailurePolicy | Record<string, unknown>;
}

export interface HookPlanDefinition {
  id: string;
  ownerType: OwnerType;
  ownerId: string;
  event: HookEventName;
  resolution: 'override' | 'compose';
  enabled: boolean;
  order: number;
  condition: HookCondition | null;
  decisionPrelude?: HookDecisionPrelude | null;
  revision: number;
  /** File-backed definitions carry the YAML they were read from. */
  sourcePath?: string;
  actions: HookPlanAction[];
}

interface ResolveInput {
  event: HookEventName;
  owners: Record<OwnerType, string>;
  metadata: Metadata;
  definitions: HookPlanDefinition[];
}

export interface ConditionEvaluation {
  matched: boolean;
  expression: string;
}

const OVERRIDE_SCOPE_ORDER: OwnerType[] = ['agent', 'project', 'user'];
const COMPOSE_SCOPE_ORDER: OwnerType[] = ['user', 'project', 'agent'];

export class EffectiveHookPlanResolver {
  resolve(input: ResolveInput) {
    const candidates = matchingDefinitions(input);
    const selection = selectDefinitions(candidates, input.metadata);
    const definitions = selection.selected.map((definition) => ({
      id: definition.id,
      ownerType: definition.ownerType,
      ownerId: definition.ownerId,
      order: definition.order,
      revision: definition.revision,
      actions: definition.actions
        .slice()
        .sort(compareOrdered)
        .map((action) => {
          const evaluation = evaluateCondition(action.condition, input.metadata);
          return {
            id: action.id,
            enabled: action.enabled,
            order: action.order,
            parallel: action.parallel === true,
            revision: action.revision,
            applicable: action.enabled && evaluation.matched,
            expression: evaluation.expression,
            config: structuredClone(action.config),
            failurePolicy: structuredClone(action.failurePolicy),
          };
        }),
    }));
    const revision = createHash('sha256')
      .update(stableJson({ event: input.event, definitions }))
      .digest('hex');
    return deepFreeze({
      event: input.event,
      revision,
      resolution: { mode: selection.mode, winnerId: selection.winnerId, disabled: selection.disabled },
      definitions,
      evaluations: selection.evaluations,
    });
  }
}

function matchingDefinitions(input: ResolveInput): HookPlanDefinition[] {
  return input.definitions.filter((definition) => definition.event === input.event && definition.ownerId === input.owners[definition.ownerType]);
}

function selectDefinitions(candidates: HookPlanDefinition[], metadata: Metadata) {
  const override = selectOverride(candidates, metadata);
  const compose = selectComposed(candidates, metadata);
  const mode = override.selected.length > 0 ? (compose.selected.length > 0 ? 'mixed' : 'override') : compose.selected.length > 0 ? 'compose' : 'empty';
  const selected = [...compose.selected, ...override.selected].sort(
    (left, right) => COMPOSE_SCOPE_ORDER.indexOf(left.ownerType) - COMPOSE_SCOPE_ORDER.indexOf(right.ownerType) || compareOrdered(left, right),
  );
  return { selected, mode, evaluations: [...override.evaluations, ...compose.evaluations], winnerId: override.winnerId, disabled: override.disabled };
}

function selectOverride(candidates: HookPlanDefinition[], metadata: Metadata) {
  const evaluations: Array<ConditionEvaluation & { definitionId: string }> = [];
  for (const scope of OVERRIDE_SCOPE_ORDER) {
    const scoped = candidates.filter((definition) => definition.resolution === 'override' && definition.ownerType === scope).sort(compareOrdered);
    for (const definition of scoped) {
      const evaluation = evaluateCondition(definition.condition, metadata);
      evaluations.push({ definitionId: definition.id, ...evaluation });
      if (!evaluation.matched) continue;
      return { selected: definition.enabled ? [definition] : [], evaluations, winnerId: definition.id, disabled: !definition.enabled };
    }
  }
  return { selected: [], evaluations, winnerId: null, disabled: false };
}

function selectComposed(candidates: HookPlanDefinition[], metadata: Metadata) {
  const selected: HookPlanDefinition[] = [];
  const evaluations: Array<ConditionEvaluation & { definitionId: string }> = [];
  for (const scope of COMPOSE_SCOPE_ORDER) {
    for (const definition of candidates.filter((item) => item.resolution === 'compose' && item.ownerType === scope).sort(compareOrdered)) {
      const evaluation = evaluateCondition(definition.condition, metadata);
      evaluations.push({ definitionId: definition.id, ...evaluation });
      if (definition.enabled && evaluation.matched) selected.push(definition);
    }
  }
  return { selected, evaluations, winnerId: null, disabled: false };
}

function compareOrdered(left: { order: number; id: string }, right: { order: number; id: string }): number {
  return left.order - right.order || left.id.localeCompare(right.id);
}

function evaluateCondition(condition: HookCondition | null, metadata: Metadata): ConditionEvaluation {
  if (!condition) return { matched: true, expression: 'always' };
  if ('conditions' in condition) return evaluateConditionGroup(condition, metadata);
  if (condition.op === 'not') return { matched: !evaluateCondition(condition.condition, metadata).matched, expression: 'not' };
  return evaluateLeafCondition(condition, metadata);
}

function evaluateConditionGroup(condition: Extract<HookCondition, { conditions: unknown }>, metadata: Metadata): ConditionEvaluation {
  const results = condition.conditions.map((item) => evaluateCondition(item, metadata).matched);
  return { matched: condition.op === 'all' ? results.every(Boolean) : results.some(Boolean), expression: condition.op };
}

function evaluateLeafCondition(condition: Exclude<HookCondition, { conditions: unknown } | { op: 'not' }>, metadata: Metadata): ConditionEvaluation {
  const actual = readPath(metadata, condition.path);
  if (condition.op === 'exists') return { matched: actual !== undefined, expression: `${condition.path} exists` };
  const expected = condition.value;
  const matched =
    condition.op === 'eq'
      ? actual === expected
      : condition.op === 'neq'
        ? actual !== expected
        : condition.op === 'in'
          ? Array.isArray(expected) && expected.includes(actual as never)
          : compareScalar(actual, expected, condition.op);
  return { matched, expression: `${condition.path} ${condition.op}` };
}

function readPath(metadata: Metadata, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Metadata)[key] : undefined), metadata);
}

function compareScalar(actual: unknown, expected: unknown, operation: 'gt' | 'gte' | 'lt' | 'lte'): boolean {
  if ((typeof actual !== 'number' && typeof actual !== 'string') || typeof actual !== typeof expected) return false;
  if (typeof actual === 'number' && typeof expected === 'number') return compareOrderedScalar(actual, expected, operation);
  if (typeof actual === 'string' && typeof expected === 'string') return compareOrderedScalar(actual, expected, operation);
  return false;
}

function compareOrderedScalar<T extends number | string>(actual: T, expected: T, operation: 'gt' | 'gte' | 'lt' | 'lte'): boolean {
  const comparison = actual < expected ? -1 : actual > expected ? 1 : 0;
  if (operation === 'gt') return comparison > 0;
  if (operation === 'gte') return comparison >= 0;
  if (operation === 'lt') return comparison < 0;
  return comparison <= 0;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Metadata)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
  return value;
}
