import { Fragment } from 'react';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { collectPresentationSecrets, redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';

const COGNITIVE_OPERATIONS = [
  'loop',
  'reasoning',
  'generation',
  'coding',
  'tool_selection',
  'tool_arguments',
  'memory_selection',
  'memory_write',
  'knowledge_selection',
  'context_selection',
  'subagent_selection',
  'workflow_transition',
] as const;

type CognitiveEvent = {
  type: string;
  payload?: Record<string, unknown> | null;
};
type AuditField = { key: string; label: string; value: string };
const outcomes = ['requested', 'completed', 'fallback', 'escalated', 'skipped', 'rejected', 'retry'] as const;
const knownReasons = ['error', 'timeout', 'low_confidence', 'invalid_decision', 'stale', 'unsupported', 'route_missing'] as const;
const copy = (key: string) => uiText(`cognitive.events.${key}`);

function operationLabel(value: unknown): string {
  return COGNITIVE_OPERATIONS.some((operation) => operation === value) ? uiText(`agents.cognitive.operation.${value}`) : copy('unknownOperation');
}

function engineLabel(ref: unknown, name: unknown, secrets: readonly string[]): { identity: string; short: string } | null {
  if (!ref || typeof ref !== 'object' || !('kind' in ref) || !('id' in ref) || typeof ref.kind !== 'string' || typeof ref.id !== 'string') return null;
  const identity = redactPresentationText(`${ref.kind}:${ref.id}`, secrets);
  const short = typeof name === 'string' && name.trim() ? redactPresentationText(name, secrets) : identity;
  return {
    identity: short === identity ? identity : `${short} (${identity})`,
    short,
  };
}

/** Presentation of allowlisted audit facts; engine configuration and full context never become UI fields. */
export function cognitiveEventPresentation(event: CognitiveEvent): {
  title: string;
  summary: string;
  fields: AuditField[];
  attention: boolean;
} | null {
  if (event.type !== 'cognitive.operation') return null;
  const payload = event.payload ?? {};
  const secrets = collectPresentationSecrets(payload);
  const engine = engineLabel(payload.engine, payload.engineName, secrets);
  const destination = engineLabel(payload.destination, payload.destinationName, secrets);
  const operation = operationLabel(payload.operation);
  const outcome = outcomes.some((candidate) => candidate === payload.outcome) ? copy(`outcome.${payload.outcome}`) : copy('unknownOutcome');
  const source = payload.source === 'explicit' ? copy('explicit') : payload.source === 'legacy' ? copy('legacy') : copy('unknownSource');
  const reason =
    typeof payload.reason === 'string'
      ? knownReasons.some((candidate) => candidate === payload.reason)
        ? copy(`reason.${payload.reason}`)
        : redactPresentationText(payload.reason, secrets)
      : null;
  const escalation = payload.escalationOperation ? operationLabel(payload.escalationOperation) : null;
  const route = [engine?.short, destination?.short ?? escalation].filter(Boolean).join(' → ');
  const summary = typeof payload.summary === 'string' ? redactPresentationText(payload.summary, secrets) : null;
  const fields: AuditField[] = [
    { key: 'operation', label: copy('operation'), value: operation },
    { key: 'outcome', label: copy('outcome'), value: outcome },
    ...(engine ? [{ key: 'engine', label: copy('engine'), value: engine.identity }] : []),
    ...(destination
      ? [
          {
            key: 'destination',
            label: copy('destination'),
            value: destination.identity,
          },
        ]
      : []),
    ...(escalation ? [{ key: 'escalation', label: copy('escalation'), value: escalation }] : []),
    ...(reason ? [{ key: 'reason', label: copy('reason'), value: reason }] : []),
    ...(summary ? [{ key: 'summary', label: copy('summary'), value: summary }] : []),
    { key: 'source', label: copy('source'), value: source },
    ...(typeof payload.agentId === 'string'
      ? [{ key: 'agent', label: uiText('components.agent.168fed'), value: redactPresentationText(payload.agentId, secrets) }]
      : []),
  ];
  return {
    title: `${operation} · ${outcome}`,
    summary: [route, reason, summary, source].filter(Boolean).join(' · '),
    fields,
    attention: payload.outcome === 'rejected',
  };
}

export function CognitiveOperationDetails({ event }: { event: CognitiveEvent }) {
  const presentation = cognitiveEventPresentation(event);
  if (!presentation) return null;
  return (
    <dl
      aria-label={copy('details')}
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(100px, auto) 1fr',
        gap: '5px 12px',
        margin: 0,
        fontSize: 12,
        lineHeight: 1.5,
      }}
    >
      {presentation.fields.map((field) => (
        <Fragment key={field.key}>
          <Text as="dt" tone="muted">{field.label}</Text>
          <dd style={{ margin: 0, overflowWrap: 'anywhere', minWidth: 0 }}>{field.value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
