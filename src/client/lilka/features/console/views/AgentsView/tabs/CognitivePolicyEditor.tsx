import { type CSSProperties, type ReactNode, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import {
  type CognitiveEngineDescriptor,
  externalLoopIncompatibleOperations,
  supportsCognitiveOperation,
} from '@/server/lilka/cognitive-runtime/domain/services/cognitive-engine-capabilities';
import {
  COGNITIVE_FALLBACK_TRIGGERS,
  COGNITIVE_OPERATION_REQUIREMENTS,
  type CognitiveCapability,
  type CognitiveEngineRef,
  type CognitiveOperation,
  type CognitivePolicy,
  type CognitiveRoute,
  CognitiveRouteSchema,
} from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export type CognitivePolicyEngineOption = Omit<CognitiveEngineDescriptor, 'capabilities'> & { capabilities: readonly CognitiveCapability[] };

export interface CognitivePolicyEditorProps {
  policy: CognitivePolicy | null;
  effectivePolicy: CognitivePolicy;
  engines: readonly CognitivePolicyEngineOption[];
  /** Uses the same preset expansion as the runtime; the editor never invents engines. */
  onPresetSelection: (preset: ExecutionStrategy) => CognitivePolicy;
  onChange: (policy: CognitivePolicy | null) => void;
  legacyExplanation?: string;
  diagnostics?: readonly { operation?: string; message: string }[];
}

const copy = (key: string, values: Record<string, string | number> = {}) => uiText(`agents.cognitive.${key}`, values);

const stack: CSSProperties = { display: 'grid', gap: 12, minWidth: 0 };
const hint: CSSProperties = { fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.5, margin: 0 };
const summaryStyle: CSSProperties = { cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '8px 0' };
// biome-ignore-start lint/style/useNamingConvention: Labels use the persisted operation and trigger keys.
const operationLabels: Record<CognitiveOperation, string> = {
  loop: 'operation.loop',
  reasoning: 'operation.reasoning',
  generation: 'operation.generation',
  coding: 'operation.coding',
  tool_selection: 'operation.tool_selection',
  tool_arguments: 'operation.tool_arguments',
  memory_selection: 'operation.memory_selection',
  memory_write: 'operation.memory_write',
  knowledge_selection: 'operation.knowledge_selection',
  context_selection: 'operation.context_selection',
  subagent_selection: 'operation.subagent_selection',
  workflow_transition: 'operation.workflow_transition',
};
const groups: Array<{ title: string; operations: CognitiveOperation[] }> = [
  { title: 'thinkingTools', operations: ['loop', 'reasoning', 'generation', 'coding', 'tool_selection', 'tool_arguments'] },
  { title: 'memoryContext', operations: ['memory_selection', 'memory_write', 'knowledge_selection', 'context_selection'] },
  { title: 'subagentsAgencies', operations: ['subagent_selection', 'workflow_transition'] },
];
const escalationOperations = ['reasoning', 'generation', 'coding'] as const;
const presets: Array<{ value: ExecutionStrategy; label: string; description: string }> = [
  { value: ExecutionStrategy.SYSTEM_2_ONLY, label: 'System 2 Only', description: 'preset.system_2_only' },
  {
    value: ExecutionStrategy.SYSTEM_2_FIRST,
    label: 'System 2 First',
    description: 'preset.system_2_first',
  },
  { value: ExecutionStrategy.SYSTEM_1_FIRST, label: 'System 1 First', description: 'preset.system_1_first' },
  {
    value: ExecutionStrategy.SYSTEM_1_ONLY,
    label: 'System 1 Only',
    description: 'preset.system_1_only',
  },
];
const triggerLabels: Record<CognitiveRoute['fallbackOn'][number], string> = {
  error: 'trigger.error',
  timeout: 'trigger.timeout',
  low_confidence: 'trigger.low_confidence',
  invalid_decision: 'trigger.invalid_decision',
  stale: 'trigger.stale',
  unsupported: 'trigger.unsupported',
};
// biome-ignore-end lint/style/useNamingConvention: Labels use the persisted operation and trigger keys.

function refKey(ref: CognitiveEngineRef): string {
  return `${ref.kind}:${ref.id}`;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ ...stack, gap: 5, fontSize: 12 }}>
      <span>{label}</span>
      {children}
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  integer,
  onChange,
}: {
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  integer?: boolean;
  onChange: (value: number | undefined) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <Field label={label}>
      <input
        aria-label={label}
        type="number"
        value={value ?? ''}
        min={min}
        max={max}
        step={integer ? 1 : 'any'}
        style={inputStyle}
        onInput={(event) => {
          const raw = event.currentTarget.value;
          const next = raw === '' ? undefined : Number(raw);
          if (
            (next === undefined && integer) ||
            (next !== undefined && (!Number.isFinite(next) || next < min || next > max || (integer && !Number.isInteger(next))))
          ) {
            setError(copy(integer ? 'requiredRange' : 'optionalRange', { min, max }));
            return;
          }
          setError(null);
          onChange(next);
        }}
      />
      {error ? (
        <span role="alert" style={{ ...hint, color: 'var(--lk-err)' }}>
          {error}
        </span>
      ) : null}
    </Field>
  );
}

function incompatibleReason(operation: CognitiveOperation, engine: CognitivePolicyEngineOption, policy: CognitivePolicy): string | null {
  if (engine.unavailableReason === 'provider_requires_external_loop') return copy('externalProviderUnavailable');
  if (engine.unavailableReason) return engine.unavailableReason;
  if (policy.deniedEngines.some((ref) => refKey(ref) === refKey(engine.ref))) return copy('denied');
  if (engine.capabilities.includes('external_loop') && operation !== 'loop') return copy('externalLoopOnly');
  const requirements = operation === 'loop' ? [policy.controller === 'closed' ? 'selection' : 'generation'] : COGNITIVE_OPERATION_REQUIREMENTS[operation];
  return supportsCognitiveOperation({ ...engine, capabilities: [...engine.capabilities] }, operation, policy.controller)
    ? null
    : copy('unsupported', { capabilities: requirements.join(' / ') });
}

function RouteEditor({
  operation,
  policy,
  engines,
  onChange,
}: {
  operation: CognitiveOperation;
  policy: CognitivePolicy;
  engines: readonly CognitivePolicyEngineOption[];
  onChange: (route: CognitiveRoute) => void;
}) {
  const label = copy(operationLabels[operation]);
  const route = policy.routes[operation] ?? CognitiveRouteSchema.parse({ engines: [] });
  const configured = route.engines;
  const selectsContext = ['memory_selection', 'knowledge_selection', 'context_selection'].includes(operation);
  const requiresResult = ['loop', 'reasoning', 'generation', 'coding', 'memory_write'].includes(operation);
  const nameOf = (ref: CognitiveEngineRef) => engines.find((engine) => refKey(engine.ref) === refKey(ref))?.name ?? refKey(ref);
  const options = (exclude: CognitiveEngineRef[] = []) => (
    <>
      <option value="">{exclude.length ? copy('selectFallback') : copy('none')}</option>
      {configured
        .filter((ref) => !engines.some((engine) => refKey(engine.ref) === refKey(ref)))
        .map((ref) => (
          <option key={refKey(ref)} value={refKey(ref)} disabled>
            {copy('missingSuffix', { engine: refKey(ref) })}
          </option>
        ))}
      {engines
        .filter((engine) => !exclude.some((ref) => refKey(ref) === refKey(engine.ref)))
        .map((engine) => {
          const reason = incompatibleReason(operation, engine, policy);
          return (
            <option key={refKey(engine.ref)} value={refKey(engine.ref)} disabled={Boolean(reason)}>
              {engine.name}
              {reason ? ` (${reason})` : ''}
            </option>
          );
        })}
    </>
  );
  return (
    <details style={{ borderTop: '1px solid var(--lk-border)' }}>
      <summary style={summaryStyle}>
        {label}
        <span style={{ ...hint, marginLeft: 8 }}>{configured.length ? configured.map(nameOf).join(' → ') : copy('unconfigured')}</span>
      </summary>
      <div style={{ ...stack, padding: '4px 0 14px' }}>
        <Field label={copy('primary')}>
          <select
            aria-label={copy('primaryAria', { operation: label })}
            value={configured[0] ? refKey(configured[0]) : ''}
            style={inputStyle}
            onChange={(event) => {
              const engine = engines.find((item) => refKey(item.ref) === event.target.value);
              onChange({ ...route, engines: engine ? [engine.ref, ...configured.slice(1).filter((ref) => refKey(ref) !== refKey(engine.ref))] : [] });
            }}
          >
            {options()}
          </select>
        </Field>
        {configured.map((ref) => {
          const engine = engines.find((item) => refKey(item.ref) === refKey(ref));
          return engine ? (
            <p key={refKey(ref)} style={hint}>
              {engine.name}: {engine.capabilities.join(', ')}
            </p>
          ) : null;
        })}
        {configured.length ? (
          <div style={stack}>
            {configured.map((ref, index) =>
              index > 0 ? (
                <div key={refKey(ref)} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontSize: 12, flex: 1 }}>{copy('fallbackPosition', { position: index, engine: nameOf(ref) })}</span>
                  <Button
                    size="sm"
                    aria-label={copy('earlierAria', { operation: label, engine: nameOf(ref) })}
                    onClick={() => {
                      const next = [...configured];
                      [next[index - 1], next[index]] = [next[index], next[index - 1]];
                      onChange({ ...route, engines: next });
                    }}
                  >
                    {copy('earlier')}
                  </Button>
                  <Button
                    size="sm"
                    aria-label={copy('removeAria', { operation: label, engine: nameOf(ref) })}
                    onClick={() => onChange({ ...route, engines: configured.filter((item) => refKey(item) !== refKey(ref)) })}
                  >
                    {copy('remove')}
                  </Button>
                </div>
              ) : null,
            )}
            <Field label={copy('addFallback')}>
              <select
                aria-label={copy('addFallbackAria', { operation: label })}
                value=""
                style={inputStyle}
                onChange={(event) => {
                  const engine = engines.find((item) => refKey(item.ref) === event.target.value);
                  if (engine) onChange({ ...route, engines: [...configured, engine.ref] });
                }}
              >
                {options(configured)}
              </select>
            </Field>
          </div>
        ) : (
          <p style={hint}>{copy(!requiresResult && route.onUnsupported === 'skip' ? 'noEngineSkip' : 'noEngineError', { operation: label })}</p>
        )}
        <details>
          <summary style={summaryStyle}>{copy('limits')}</summary>
          <div style={stack}>
            <p style={hint}>{copy('orderedHelp')}</p>
            {operation === 'loop' &&
            configured.some((ref) => engines.some((engine) => refKey(engine.ref) === refKey(ref) && engine.capabilities.includes('external_loop'))) ? (
              <p style={hint}>{copy('externalLoopRecovery')}</p>
            ) : null}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 6 }}>
              {COGNITIVE_FALLBACK_TRIGGERS.map((trigger) => (
                <Toggle
                  key={trigger}
                  on={route.fallbackOn.includes(trigger)}
                  label={copy(triggerLabels[trigger])}
                  ariaLabel={copy('fallbackAria', { operation: label, trigger })}
                  onChange={(enabled) =>
                    onChange({ ...route, fallbackOn: enabled ? [...route.fallbackOn, trigger] : route.fallbackOn.filter((item) => item !== trigger) })
                  }
                />
              ))}
            </div>
            {!route.fallbackOn.length ? <p style={hint}>{copy('fallbackDisabled')}</p> : null}
            {!selectsContext ? (
              <>
                <Field label={copy('escalation')}>
                  <select
                    aria-label={copy('escalationAria', { operation: label })}
                    value={route.escalateTo ?? ''}
                    style={inputStyle}
                    onChange={(event) =>
                      onChange({ ...route, escalateTo: event.target.value ? (event.target.value as CognitiveRoute['escalateTo']) : undefined })
                    }
                  >
                    <option value="">{copy('noEscalation')}</option>
                    {route.escalateTo && !policy.routes[route.escalateTo]?.engines.length ? (
                      <option value={route.escalateTo} disabled>
                        {copy('escalationMissing', { operation: copy(operationLabels[route.escalateTo]) })}
                      </option>
                    ) : null}
                    {escalationOperations
                      .filter((target) => target !== operation && policy.routes[target]?.engines.length)
                      .map((target) => (
                        <option key={target} value={target}>
                          {copy(operationLabels[target])}
                        </option>
                      ))}
                  </select>
                </Field>
                <p style={hint}>{copy('escalationHelp')}</p>
              </>
            ) : (
              <p style={hint}>{copy('contextSelectionHelp')}</p>
            )}
            {!requiresResult ? (
              <Field label={copy('whenUnsupported')}>
                <select
                  aria-label={copy('unsupportedAria', { operation: label })}
                  value={route.onUnsupported}
                  style={inputStyle}
                  onChange={(event) => onChange({ ...route, onUnsupported: event.target.value as CognitiveRoute['onUnsupported'] })}
                >
                  <option value="error">{copy('stop')}</option>
                  <option value="skip">{copy('skip')}</option>
                </select>
              </Field>
            ) : (
              <p style={hint}>{copy('requiredResultHelp')}</p>
            )}
            <NumberField
              label={copy('timeoutAria', { operation: label })}
              value={route.timeoutMs}
              min={100}
              max={300000}
              integer
              onChange={(timeoutMs) => timeoutMs !== undefined && onChange({ ...route, timeoutMs })}
            />
            <NumberField
              label={copy('retriesAria', { operation: label })}
              value={route.maxRetries}
              min={0}
              max={5}
              integer
              onChange={(maxRetries) => maxRetries !== undefined && onChange({ ...route, maxRetries })}
            />
            <NumberField
              label={copy('confidenceAria', { operation: label })}
              value={route.minConfidence}
              min={0}
              max={1}
              onChange={(minConfidence) => onChange({ ...route, minConfidence })}
            />
            {route.minConfidence !== undefined &&
            configured.some((ref) => !engines.find((engine) => refKey(engine.ref) === refKey(ref))?.capabilities.includes('confidence')) ? (
              <InlineStatus compact tone="warning">
                {copy('confidenceHelp')}
              </InlineStatus>
            ) : null}
            <Toggle
              on={route.preferSpeculativeFanOut}
              label={copy('fanOut')}
              ariaLabel={copy('fanOutAria', { operation: label })}
              onChange={(preferSpeculativeFanOut) => onChange({ ...route, preferSpeculativeFanOut })}
            />
          </div>
        </details>
      </div>
    </details>
  );
}

function SelectionFallback({
  label,
  value,
  onChange,
}: {
  label: string;
  value: CognitivePolicy['memory']['selectionFallback'];
  onChange: (value: CognitivePolicy['memory']['selectionFallback']) => void;
}) {
  return (
    <Field label={label}>
      <select
        aria-label={label}
        style={inputStyle}
        value={value}
        onChange={(event) => onChange(event.target.value as CognitivePolicy['memory']['selectionFallback'])}
      >
        <option value="retrieval_order">{copy('retrievalOrder')}</option>
        <option value="skip">{copy('exclude')}</option>
        <option value="error">{copy('stop')}</option>
      </select>
    </Field>
  );
}

/** Controlled editor: every change is a complete policy; null keeps legacy interpretation. */
export function CognitivePolicyEditor({
  policy,
  effectivePolicy,
  engines,
  onPresetSelection,
  onChange,
  legacyExplanation,
  diagnostics = [],
}: CognitivePolicyEditorProps) {
  const current = policy ?? effectivePolicy;
  const boundaryEngines = [
    ...engines,
    ...current.deniedEngines
      .filter((ref) => !engines.some((engine) => refKey(engine.ref) === refKey(ref)))
      .map((ref) => ({ ref, name: refKey(ref), capabilities: [], unavailableReason: copy('missing') })),
  ];
  const custom = (next: CognitivePolicy) => onChange({ ...next, preset: undefined });
  const issues = [...diagnostics.map((item) => `${item.operation ? `${item.operation}: ` : ''}${item.message}`)];
  if (policy) {
    for (const operation of externalLoopIncompatibleOperations(current))
      issues.push(copy('externalLoopAction', { operation: copy(operationLabels[operation]) }));
  }
  for (const [operation, route] of Object.entries(current.routes)) {
    for (const ref of route.engines) {
      const engine = engines.find((item) => refKey(item.ref) === refKey(ref));
      const reason = engine ? incompatibleReason(operation as CognitiveOperation, engine, current) : null;
      if (!engine) issues.push(copy('missingOperation', { operation: copy(operationLabels[operation as CognitiveOperation]), engine: refKey(ref) }));
      else if (reason) issues.push(`${copy(operationLabels[operation as CognitiveOperation])}: ${engine.name} ${reason}`);
    }
  }
  return (
    <CollapsibleCard defaultExpanded title={copy('title')} subtitle={copy('subtitle')}>
      <div style={stack}>
        <Field label={copy('preset')}>
          <select
            aria-label={copy('presetAria')}
            value={policy ? (policy.preset ?? 'custom') : 'legacy'}
            style={inputStyle}
            onChange={(event) => {
              if (event.target.value === 'legacy') onChange(null);
              else if (event.target.value === 'custom') custom(current);
              else onChange(onPresetSelection(event.target.value as ExecutionStrategy));
            }}
          >
            <option value="legacy">{copy('legacy')}</option>
            <option value="custom">{copy('custom')}</option>
            {presets.map((preset) => (
              <option key={preset.value} value={preset.value}>
                {preset.label}
              </option>
            ))}
          </select>
        </Field>
        <p style={hint}>
          {policy ? ((policy.preset ? copy(`preset.${policy.preset}`) : undefined) ?? copy('customHelp')) : (legacyExplanation ?? copy('legacyHelp'))}
        </p>
        <p style={hint}>{copy('auxiliaryHelp')}</p>
        {issues.length ? (
          <InlineStatus tone="error" title={copy('attention')}>
            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
              {[...new Set(issues)].map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </InlineStatus>
        ) : null}
        <div>
          <Button size="sm" aria-label={policy ? copy('restoreLegacy') : copy('customize')} onClick={() => (policy ? onChange(null) : custom(current))}>
            {policy ? copy('restoreLegacy') : copy('customize')}
          </Button>
        </div>
        <details>
          <summary style={summaryStyle}>{copy('operations')}</summary>
          <div style={stack}>
            <Field label={copy('controller')}>
              <select
                aria-label={copy('controllerAria')}
                value={current.controller}
                style={inputStyle}
                onChange={(event) => custom({ ...current, controller: event.target.value as CognitivePolicy['controller'] })}
              >
                <option value="generative">{copy('generative')}</option>
                <option value="closed">{copy('closed')}</option>
              </select>
            </Field>
            {groups.map((group) => (
              <section key={group.title} style={stack}>
                <strong style={{ fontSize: 12 }}>{copy(group.title)}</strong>
                <div>
                  {group.operations.map((operation) => (
                    <RouteEditor
                      key={operation}
                      operation={operation}
                      policy={current}
                      engines={engines}
                      onChange={(route) => custom({ ...current, routes: { ...current.routes, [operation]: route } })}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </details>
        <details>
          <summary style={summaryStyle}>{copy('memoryKnowledge')}</summary>
          <div style={stack}>
            <Toggle
              on={current.memory.retrieval}
              label={copy('retrieveMemory')}
              onChange={(retrieval) => custom({ ...current, memory: { ...current.memory, retrieval } })}
            />
            <fieldset style={{ border: '1px solid var(--lk-border)', borderRadius: 6 }}>
              <legend style={{ fontSize: 12 }}>{copy('memoryScopes')}</legend>
              {Object.values(MemoryScopeType).map((scope) => (
                <Toggle
                  key={scope}
                  on={current.memory.scopes.includes(scope)}
                  label={scope === MemoryScopeType.USER ? copy('user') : copy('project')}
                  ariaLabel={copy('scopeAria', { scope })}
                  onChange={(enabled) =>
                    custom({
                      ...current,
                      memory: {
                        ...current.memory,
                        scopes: enabled ? [...current.memory.scopes, scope] : current.memory.scopes.filter((item) => item !== scope),
                      },
                    })
                  }
                />
              ))}
            </fieldset>
            <NumberField
              label={copy('memoryLimit')}
              value={current.memory.maxResults}
              min={0}
              max={100}
              integer
              onChange={(maxResults) => maxResults !== undefined && custom({ ...current, memory: { ...current.memory, maxResults } })}
            />
            <SelectionFallback
              label={copy('memoryFallback')}
              value={current.memory.selectionFallback}
              onChange={(selectionFallback) => custom({ ...current, memory: { ...current.memory, selectionFallback } })}
            />
            <Field label={copy('memoryWrites')}>
              <select
                aria-label={copy('memoryWrites')}
                style={inputStyle}
                value={current.memory.writeMode}
                onChange={(event) =>
                  custom({ ...current, memory: { ...current.memory, writeMode: event.target.value as CognitivePolicy['memory']['writeMode'] } })
                }
              >
                <option value="tools">{copy('memoryTools')}</option>
                <option value="disabled">{copy('memoryDisabled')}</option>
              </select>
            </Field>
            <Toggle
              on={current.knowledge.retrieval}
              label={copy('retrieveKnowledge')}
              onChange={(retrieval) => custom({ ...current, knowledge: { ...current.knowledge, retrieval } })}
            />
            <SelectionFallback
              label={copy('knowledgeFallback')}
              value={current.knowledge.selectionFallback}
              onChange={(selectionFallback) => custom({ ...current, knowledge: { ...current.knowledge, selectionFallback } })}
            />
            <p style={hint}>{copy('selectionHelp')}</p>
          </div>
        </details>
        <details>
          <summary style={summaryStyle}>{copy('boundaries')}</summary>
          <div style={stack}>
            <p style={hint}>{copy('deniedHelp')}</p>
            {boundaryEngines.map((engine) => (
              <Toggle
                key={refKey(engine.ref)}
                on={current.deniedEngines.some((ref) => refKey(ref) === refKey(engine.ref))}
                label={engine.name}
                ariaLabel={copy('denyAria', { engine: engine.name })}
                onChange={(denied) =>
                  custom({
                    ...current,
                    deniedEngines: denied ? [...current.deniedEngines, engine.ref] : current.deniedEngines.filter((ref) => refKey(ref) !== refKey(engine.ref)),
                  })
                }
              />
            ))}
            <p style={hint}>{copy('childrenHelp')}</p>
          </div>
        </details>
        <details>
          <summary style={summaryStyle}>{copy('inspect')}</summary>
          <pre style={{ ...hint, overflowX: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify(current, null, 2)}</pre>
        </details>
      </div>
    </CollapsibleCard>
  );
}
