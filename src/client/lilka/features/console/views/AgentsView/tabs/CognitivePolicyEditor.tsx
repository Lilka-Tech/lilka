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
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

export type CognitivePolicyEngineOption = Omit<CognitiveEngineDescriptor, 'capabilities'> & { capabilities: readonly CognitiveCapability[] };

export interface CognitivePolicyEditorProps {
  policy: CognitivePolicy | null;
  effectivePolicy: CognitivePolicy;
  engines: readonly CognitivePolicyEngineOption[];
  onChange: (policy: CognitivePolicy | null) => void;
  legacyExplanation?: string;
  diagnostics?: readonly { operation?: string; message: string }[];
}

const copy = (key: string, values: Record<string, string | number> = {}) => uiText(`agents.cognitive.${key}`, values);

const stack: CSSProperties = { display: 'grid', gap: 12, minWidth: 0 };
const compositionStack: CSSProperties = { display: 'grid', gap: 16, minWidth: 0 };
const hint: CSSProperties = { fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.55, margin: 0 };
const fieldLabel: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)', lineHeight: 1.4 };
const introCallout: CSSProperties = {
  display: 'grid',
  gap: 8,
  padding: '12px 14px',
  borderRadius: 'var(--lk-r-md)',
  background: 'var(--lk-bg-3)',
  border: '1px solid var(--lk-border)',
};
const primaryPanel: CSSProperties = {
  display: 'grid',
  gap: 10,
  padding: '14px 16px',
  borderRadius: 'var(--lk-r-md)',
  border: '1px solid var(--lk-border-strong)',
  background: 'var(--lk-bg-2)',
};
const advancedSections: CSSProperties = { display: 'grid', gap: 10, minWidth: 0, paddingTop: 4 };
const sectionPanel: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-md)',
  padding: '0 14px',
  background: 'var(--lk-panel)',
};
const sectionSummary: CSSProperties = {
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  padding: '13px 0',
  lineHeight: 1.4,
};
const summaryStyle: CSSProperties = { ...sectionSummary, padding: '10px 0' };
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
  { title: 'thinkingTools', operations: ['reasoning', 'generation', 'coding', 'tool_selection', 'tool_arguments'] },
  { title: 'memoryContext', operations: ['memory_selection', 'memory_write', 'knowledge_selection', 'context_selection'] },
  { title: 'subagentsAgencies', operations: ['subagent_selection', 'workflow_transition'] },
];
const escalationOperations = ['reasoning', 'generation', 'coding'] as const;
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
    <div style={{ ...stack, gap: 6, fontSize: 12 }}>
      <span style={fieldLabel}>{label}</span>
      {children}
    </div>
  );
}

function CompositionSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details style={sectionPanel}>
      <summary style={sectionSummary}>{title}</summary>
      <div style={{ ...stack, padding: '4px 0 16px' }}>{children}</div>
    </details>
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

function memoryWriterState(policy: CognitivePolicy): 'disabled' | 'controller' | 'empty' | 'dedicated' {
  if (policy.memory.writeMode === 'disabled') return 'disabled';
  const route = policy.routes.memory_write;
  if (!route) return 'controller';
  return route.engines.length ? 'dedicated' : 'empty';
}

type RouteEditorProps = {
  operation: CognitiveOperation;
  policy: CognitivePolicy;
  engines: readonly CognitivePolicyEngineOption[];
  onChange: (route: CognitiveRoute | undefined) => void;
};
type RouteControlProps = RouteEditorProps & { route: CognitiveRoute };

function engineName(ref: CognitiveEngineRef, engines: readonly CognitivePolicyEngineOption[]): string {
  return engines.find((engine) => refKey(engine.ref) === refKey(ref))?.name ?? refKey(ref);
}

function RouteEngineOptions({ operation, policy, engines, route, exclude = [] }: RouteControlProps & { exclude?: CognitiveEngineRef[] }) {
  const isMemoryPrimary = operation === 'memory_write' && !exclude.length;
  return (
    <>
      {isMemoryPrimary ? <option value="controller">{copy('memoryWriter.controller')}</option> : null}
      <option value="">{exclude.length ? copy('selectFallback') : copy(isMemoryPrimary ? 'memoryWriter.empty' : 'none')}</option>
      {route.engines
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
}

function PrimaryEngineControl(props: RouteControlProps) {
  const { operation, policy, engines, route, onChange } = props;
  const usesNormalMemoryFlow = operation === 'memory_write' && !policy.routes.memory_write;
  const value = usesNormalMemoryFlow ? 'controller' : route.engines[0] ? refKey(route.engines[0]) : '';
  return (
    <Field label={copy('primary')}>
      <select
        aria-label={copy('primaryAria', { operation: copy(operationLabels[operation]) })}
        value={value}
        style={inputStyle}
        onChange={(event) => {
          if (operation === 'memory_write' && event.target.value === 'controller') return onChange(undefined);
          const engine = engines.find((item) => refKey(item.ref) === event.target.value);
          const next = engine ? [engine.ref, ...route.engines.slice(1).filter((ref) => refKey(ref) !== refKey(engine.ref))] : [];
          onChange({ ...route, engines: next });
        }}
      >
        <RouteEngineOptions {...props} />
      </select>
    </Field>
  );
}

function RouteFallbackControls(props: RouteControlProps) {
  const { operation, engines, route, onChange } = props;
  const label = copy(operationLabels[operation]);
  return (
    <div style={stack}>
      {route.engines.slice(1).map((ref, fallbackIndex) => {
        const index = fallbackIndex + 1;
        const name = engineName(ref, engines);
        return (
          <div key={refKey(ref)} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontSize: 12, flex: 1 }}>{copy('fallbackPosition', { position: index, engine: name })}</span>
            <Button
              size="sm"
              aria-label={copy('earlierAria', { operation: label, engine: name })}
              onClick={() => {
                const next = [...route.engines];
                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                onChange({ ...route, engines: next });
              }}
            >
              {copy('earlier')}
            </Button>
            <Button
              size="sm"
              aria-label={copy('removeAria', { operation: label, engine: name })}
              onClick={() => onChange({ ...route, engines: route.engines.filter((item) => refKey(item) !== refKey(ref)) })}
            >
              {copy('remove')}
            </Button>
          </div>
        );
      })}
      <Field label={copy('addFallback')}>
        <select
          aria-label={copy('addFallbackAria', { operation: label })}
          value=""
          style={inputStyle}
          onChange={(event) => {
            const engine = engines.find((item) => refKey(item.ref) === event.target.value);
            if (engine) onChange({ ...route, engines: [...route.engines, engine.ref] });
          }}
        >
          <RouteEngineOptions {...props} exclude={route.engines} />
        </select>
      </Field>
    </div>
  );
}

function RouteEscalationControl({ operation, policy, route, onChange }: RouteControlProps) {
  if (['memory_selection', 'knowledge_selection', 'context_selection'].includes(operation)) return <p style={hint}>{copy('contextSelectionHelp')}</p>;
  return (
    <>
      <Field label={copy('escalation')}>
        <select
          aria-label={copy('escalationAria', { operation: copy(operationLabels[operation]) })}
          value={route.escalateTo ?? ''}
          style={inputStyle}
          onChange={(event) => onChange({ ...route, escalateTo: event.target.value ? (event.target.value as CognitiveRoute['escalateTo']) : undefined })}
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
  );
}

function requiresOperationResult(operation: CognitiveOperation): boolean {
  return ['loop', 'reasoning', 'generation', 'coding', 'memory_write'].includes(operation);
}

function RouteUnsupportedControl({ operation, route, onChange }: RouteControlProps) {
  if (operation === 'memory_write') return null;
  if (requiresOperationResult(operation)) return <p style={hint}>{copy('requiredResultHelp')}</p>;
  return (
    <Field label={copy('whenUnsupported')}>
      <select
        aria-label={copy('unsupportedAria', { operation: copy(operationLabels[operation]) })}
        value={route.onUnsupported}
        style={inputStyle}
        onChange={(event) => onChange({ ...route, onUnsupported: event.target.value as CognitiveRoute['onUnsupported'] })}
      >
        <option value="error">{copy('stop')}</option>
        <option value="skip">{copy('skip')}</option>
      </select>
    </Field>
  );
}

function RouteInferenceLimits({ operation, engines, route, onChange }: RouteControlProps) {
  const label = copy(operationLabels[operation]);
  const missingConfidence = route.engines.some((ref) => !engines.find((engine) => refKey(engine.ref) === refKey(ref))?.capabilities.includes('confidence'));
  return (
    <>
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
      {route.minConfidence !== undefined && missingConfidence ? (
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
    </>
  );
}

function RouteLimits(props: RouteControlProps) {
  const { operation, engines, route, onChange } = props;
  const externalLoop =
    operation === 'loop' &&
    route.engines.some((ref) => engines.some((engine) => refKey(engine.ref) === refKey(ref) && engine.capabilities.includes('external_loop')));
  return (
    <details>
      <summary style={summaryStyle}>{copy('limits')}</summary>
      <div style={stack}>
        <p style={hint}>{copy('orderedHelp')}</p>
        {externalLoop ? <p style={hint}>{copy('externalLoopRecovery')}</p> : null}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 6 }}>
          {COGNITIVE_FALLBACK_TRIGGERS.map((trigger) => (
            <Toggle
              key={trigger}
              on={route.fallbackOn.includes(trigger)}
              label={copy(triggerLabels[trigger])}
              ariaLabel={copy('fallbackAria', { operation: copy(operationLabels[operation]), trigger })}
              onChange={(enabled) =>
                onChange({ ...route, fallbackOn: enabled ? [...route.fallbackOn, trigger] : route.fallbackOn.filter((item) => item !== trigger) })
              }
            />
          ))}
        </div>
        {!route.fallbackOn.length ? <p style={hint}>{copy('fallbackDisabled')}</p> : null}
        <RouteEscalationControl {...props} />
        <RouteUnsupportedControl {...props} />
        <RouteInferenceLimits {...props} />
      </div>
    </details>
  );
}

function RouteEngineSummary({ operation, policy, engines, route }: RouteControlProps): string {
  if (operation === 'memory_write') {
    const state = memoryWriterState(policy);
    if (state !== 'dedicated') return copy(`memoryWriter.${state}`);
  }
  return route.engines.length ? route.engines.map((ref) => engineName(ref, engines)).join(' → ') : copy('unconfigured');
}

function EmptyRouteHelp({ operation, route }: RouteControlProps) {
  if (operation === 'memory_write') return null;
  return (
    <p style={hint}>
      {copy(!requiresOperationResult(operation) && route.onUnsupported === 'skip' ? 'noEngineSkip' : 'noEngineError', {
        operation: copy(operationLabels[operation]),
      })}
    </p>
  );
}

function RouteEditor(props: RouteEditorProps) {
  const { operation, policy, engines } = props;
  const route = policy.routes[operation] ?? CognitiveRouteSchema.parse({ engines: [] });
  const controls = { ...props, route };
  const writerState = operation === 'memory_write' ? memoryWriterState(policy) : undefined;
  return (
    <details style={{ borderTop: '1px solid var(--lk-border)' }}>
      <summary style={summaryStyle}>
        {copy(operationLabels[operation])}
        <span style={{ ...hint, marginLeft: 8 }}>
          <RouteEngineSummary {...controls} />
        </span>
      </summary>
      <div style={{ ...stack, padding: '4px 0 14px' }}>
        {writerState ? (
          <>
            <p style={hint}>{copy(`memoryWriter.${writerState}Help`)}</p>
            <p style={hint}>{copy('memoryWriter.closedHelp')}</p>
          </>
        ) : null}
        <PrimaryEngineControl {...controls} />
        {route.engines.map((ref) => {
          const engine = engines.find((item) => refKey(item.ref) === refKey(ref));
          return engine ? (
            <p key={refKey(ref)} style={hint}>
              {engine.name}: {engine.capabilities.join(', ')}
            </p>
          ) : null;
        })}
        {route.engines.length ? <RouteFallbackControls {...controls} /> : <EmptyRouteHelp {...controls} />}
        {!writerState || route.engines.length ? <RouteLimits {...controls} /> : null}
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

/** Every edit saves one complete composition. Legacy fields are migration input only. */
export function CognitivePolicyEditor({ policy, effectivePolicy, engines, onChange, legacyExplanation, diagnostics = [] }: CognitivePolicyEditorProps) {
  const current = policy ?? effectivePolicy;
  const primary = current.routes.loop?.engines[0];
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
    <CollapsibleCard defaultExpanded title={uiText('agents.composition.title')} subtitle={uiText('agents.composition.subtitle')}>
      <div style={compositionStack}>
        <div style={introCallout}>
          <p style={hint}>{uiText('agents.composition.help')}</p>
          {current.preset ? <p style={hint}>{uiText('agents.composition.origin', { name: current.preset.replaceAll('_', ' ') })}</p> : null}
          {!policy ? <p style={hint}>{legacyExplanation ?? uiText('agents.composition.migrated')}</p> : null}
        </div>
        <section style={primaryPanel}>
          <Field label={uiText('agents.composition.primary')}>
            <select
              aria-label={uiText('agents.composition.primary')}
              style={inputStyle}
              value={current.routes.loop?.engines[0] ? refKey(current.routes.loop.engines[0]) : ''}
              onChange={(event) => {
                const selected = engines.find((engine) => refKey(engine.ref) === event.target.value);
                const loop = current.routes.loop ?? {
                  engines: [],
                  fallbackOn: [],
                  onUnsupported: 'error',
                  timeoutMs: 30000,
                  maxRetries: 0,
                  preferSpeculativeFanOut: false,
                };
                custom({
                  ...current,
                  controller: selected?.ref.kind === 'decision' ? 'closed' : 'generative',
                  routes: { ...current.routes, loop: { ...loop, engines: selected ? [selected.ref] : [] } },
                });
              }}
            >
              <option value="">{copy('none')}</option>
              {primary && !engines.some((engine) => refKey(engine.ref) === refKey(primary)) ? (
                <option value={refKey(primary)}>{copy('missingSuffix', { engine: refKey(primary) })}</option>
              ) : null}
              {engines.map((engine) => (
                <option
                  key={refKey(engine.ref)}
                  value={refKey(engine.ref)}
                  disabled={Boolean(engine.unavailableReason) || current.deniedEngines.some((ref) => refKey(ref) === refKey(engine.ref))}
                >
                  {engine.name}
                  {engine.unavailableReason
                    ? ` (${engine.unavailableReason === 'provider_requires_external_loop' ? copy('externalProviderUnavailable') : engine.unavailableReason})`
                    : ''}
                </option>
              ))}
            </select>
          </Field>
          <p style={hint}>{uiText('agents.composition.auxiliaries')}</p>
        </section>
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
        {!policy ? (
          <Button size="sm" aria-label={copy('customize')} onClick={() => custom(current)}>
            {copy('customize')}
          </Button>
        ) : null}
        <div style={advancedSections}>
          <CompositionSection title={copy('operations')}>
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
              <RouteEditor
                operation="loop"
                policy={current}
                engines={engines}
                onChange={(route) => {
                  const routes = { ...current.routes };
                  if (route) routes.loop = route;
                  else delete routes.loop;
                  custom({ ...current, routes });
                }}
              />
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
                        onChange={(route) => {
                          const routes = { ...current.routes };
                          if (route) routes[operation] = route;
                          else delete routes[operation];
                          custom({ ...current, routes });
                        }}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </CompositionSection>
          <CompositionSection title={copy('memoryKnowledge')}>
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
          </CompositionSection>
          <CompositionSection title={copy('boundaries')}>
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
                      deniedEngines: denied
                        ? [...current.deniedEngines, engine.ref]
                        : current.deniedEngines.filter((ref) => refKey(ref) !== refKey(engine.ref)),
                    })
                  }
                />
              ))}
              <p style={hint}>{copy('childrenHelp')}</p>
              {(['maxCalls', 'maxConcurrent', 'maxDepth'] as const).map((key) => (
                <NumberField
                  key={key}
                  label={uiText(`agents.composition.${key}`)}
                  value={current.children[key] ?? 3}
                  min={key === 'maxCalls' ? 0 : 1}
                  max={key === 'maxCalls' ? 100 : 16}
                  integer
                  onChange={(value) => value !== undefined && custom({ ...current, children: { ...current.children, [key]: value } })}
                />
              ))}
            </div>
          </CompositionSection>
          <CompositionSection title={copy('inspect')}>
            <pre
              style={{
                ...hint,
                margin: 0,
                padding: '10px 12px',
                borderRadius: 'var(--lk-r-sm)',
                background: 'var(--lk-bg-3)',
                border: '1px solid var(--lk-border)',
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
                fontFamily: 'var(--lk-ff-mono)',
                fontSize: 11,
              }}
            >
              {JSON.stringify(current, null, 2)}
            </pre>
          </CompositionSection>
        </div>
      </div>
    </CollapsibleCard>
  );
}
