import { memo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

export interface InlineDelegationMarker {
  harnessLabel: string;
  modelLabel: string;
  status: 'running' | 'completed' | 'error' | 'cancelled';
  prompt: string;
  resultText: string;
  durationMs?: number;
  toolSteps?: Array<{ name: string; status: 'done' | 'error' }>;
  error?: string;
}

/** Parses a tool output as a `__lilka_render: 'inline_delegation'` marker. */
export function parseInlineDelegationMarker(output: string | undefined): InlineDelegationMarker | null {
  if (!output) return null;
  try {
    const parsed = JSON.parse(output);
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.__lilka_render === 'inline_delegation' &&
      typeof parsed.harnessLabel === 'string' &&
      typeof parsed.modelLabel === 'string'
    ) {
      const status =
        parsed.status === 'running' || parsed.status === 'completed' || parsed.status === 'error' || parsed.status === 'cancelled'
          ? parsed.status
          : 'completed';
      return {
        harnessLabel: parsed.harnessLabel,
        modelLabel: parsed.modelLabel,
        status,
        prompt: typeof parsed.prompt === 'string' ? parsed.prompt : '',
        resultText: typeof parsed.resultText === 'string' ? parsed.resultText : '',
        durationMs: typeof parsed.durationMs === 'number' ? parsed.durationMs : undefined,
        toolSteps: Array.isArray(parsed.toolSteps)
          ? parsed.toolSteps.filter(
              (item: unknown): item is { name: string; status: 'done' | 'error' } =>
                Boolean(item) && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string',
            )
          : undefined,
        error: typeof parsed.error === 'string' ? parsed.error : undefined,
      };
    }
  } catch {
    // Not JSON or not an inline delegation marker.
  }
  return null;
}

function formatDuration(ms?: number): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

/** Expandable inline delegation card displayed inside the main conversation timeline, focused on harness/model. */
export const InlineDelegationCard = memo(function InlineDelegationCard({
  harnessLabel,
  modelLabel,
  status,
  prompt,
  resultText,
  durationMs,
  toolSteps,
  error,
}: InlineDelegationMarker) {
  const [expanded, setExpanded] = useState(status === 'error');
  const duration = formatDuration(durationMs);
  const chipTone = status === 'completed' ? 'ok' : status === 'running' ? 'run' : 'default';
  const statusLabel =
    status === 'completed'
      ? uiText('delegation.inline.statusCompleted')
      : status === 'running'
        ? uiText('delegation.inline.statusRunning')
        : status === 'cancelled'
          ? uiText('delegation.inline.statusCancelled')
          : uiText('delegation.inline.statusError');

  const headerTitle = modelLabel && modelLabel !== 'default' && modelLabel !== harnessLabel ? `${harnessLabel}:${modelLabel}` : harnessLabel;

  return (
    <Panel
      as="div"
      radius={8}
      data-testid="inline-delegation-card"
      style={{
        marginTop: 8,
        border: '1px solid var(--lk-divider)',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
          color: 'inherit',
        }}
      >
        <Inline gap={8} align="center" wrap>
          <Icon name="ChevR" size="sm" style={{ transform: expanded ? 'rotate(90deg)' : undefined, transition: 'transform 120ms ease' }} />
          <Icon name="Model" size="sm" />
          <Text as="span" size={12} weight={600}>
            {headerTitle}
          </Text>
          <Chip tone={chipTone}>{statusLabel}</Chip>
        </Inline>
        <Inline gap={8} align="center">
          {toolSteps && toolSteps.length > 0 ? (
            <Text as="span" size={11} tone="muted">
              {toolSteps.length} {uiText('delegation.inline.steps')}
            </Text>
          ) : null}
          {duration ? (
            <Text as="span" size={11} tone="muted">
              {duration}
            </Text>
          ) : null}
        </Inline>
      </button>

      {expanded ? (
        <div
          style={{
            borderTop: '1px solid var(--lk-divider)',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {prompt ? (
            <div>
              <Text as="div" size={11} weight={600} tone="muted">
                {uiText('delegation.inline.task')}
              </Text>
              <Text as="div" size={12} leading={1.45} style={{ whiteSpace: 'pre-wrap' }}>
                {prompt}
              </Text>
            </div>
          ) : null}

          {toolSteps && toolSteps.length > 0 ? (
            <Inline gap={6} wrap>
              {toolSteps.map((step, index) => (
                <Chip key={`${step.name}:${index}`} tone={step.status === 'done' ? 'ok' : 'default'}>
                  {step.name}
                </Chip>
              ))}
            </Inline>
          ) : null}

          {error ? (
            <Text as="div" size={12} style={{ color: 'var(--lk-danger)', whiteSpace: 'pre-wrap' }}>
              {error}
            </Text>
          ) : null}

          {resultText ? (
            <div>
              <Text as="div" size={11} weight={600} tone="muted">
                {uiText('delegation.inline.output')}
              </Text>
              <Text as="div" size={12} leading={1.5} style={{ whiteSpace: 'pre-wrap' }}>
                {resultText}
              </Text>
            </div>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
});
