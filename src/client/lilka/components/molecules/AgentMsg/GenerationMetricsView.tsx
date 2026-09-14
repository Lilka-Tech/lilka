import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';

type Usage = { inputTokens?: number; outputTokens?: number; costUsd?: number; costStatus?: 'local' | 'calculated' | 'unavailable' };
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined);
const formatCost = (value: number) =>
  value > 0 && value < 0.00000001 ? '< 0.00000001' : new Intl.NumberFormat(UI_LOCALE, { maximumFractionDigits: 8 }).format(value);
const format = (value: number | undefined, suffix = '') =>
  value === undefined ? uiText('components.unavailable.92e0e0') : `${new Intl.NumberFormat(UI_LOCALE, { maximumFractionDigits: 2 }).format(value)}${suffix}`;

export function GenerationMetricsView({
  telemetry,
  usage,
  duration,
  streaming,
}: {
  telemetry?: unknown;
  usage?: Usage | null;
  duration?: string;
  streaming: boolean;
}) {
  const preference = useConversationPresentation();
  if (!preference?.showMetrics) return null;
  const raw = telemetry && typeof telemetry === 'object' ? (telemetry as Record<string, unknown>) : {};
  const measured = raw.version === 1 && raw.source === 'lilka-observed-ai-stream' ? raw : {};
  const interval = number(measured.generationIntervalMs);
  const output = number(measured.outputTokens);
  const rate = !streaming && interval !== undefined && interval > 0 && output !== undefined ? output / (interval / 1000) : undefined;
  const first = !streaming ? number(measured.timeToFirstDeltaMs) : undefined;
  const cost =
    usage?.costStatus === 'local'
      ? uiText('components.local.no.per.token.charge.92b5c8')
      : usage?.costStatus !== 'unavailable' && usage && number(usage.costUsd) !== undefined
        ? uiText('components.estimated.us.9c8a84', { value0: formatCost(number(usage.costUsd) ?? 0) })
        : uiText('components.unavailable.92e0e0');
  return (
    <details
      aria-label={uiText('components.generation.metrics.4d92a9')}
      style={{ fontSize: 12, color: 'var(--lk-fg-2)', minWidth: 0, overflowWrap: 'anywhere' }}
    >
      <summary
        style={{ cursor: 'pointer', minHeight: 32 }}
        title={uiText('components.final.average.of.provider.reported.output.tokens.during.observed.acb523')}
      >
        {uiText('components.metrics.92e3ba')}{' '}
        {streaming
          ? uiText('components.awaiting.completion.d11283')
          : rate === undefined
            ? uiText('components.tokens.s.unavailable.ad4beb')
            : uiText('components.tokens.s.final.average.3edc8d', { value0: format(rate) })}
      </summary>
      <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8, margin: '8px 0' }}>
        <dt>{uiText('components.recorded.execution.time.dab942')}</dt>
        <dd style={{ margin: 0 }}>{duration ?? uiText('components.unavailable.92e0e0')}</dd>
        <dt>{uiText('components.time.to.first.token.55ade6')}</dt>
        <dd style={{ margin: 0 }}>{format(first, ' ms')}</dd>
        <dt>{uiText('components.input.tokens.provider.16e2af')}</dt>
        <dd style={{ margin: 0 }}>{format(number(usage?.inputTokens))}</dd>
        <dt>{uiText('components.output.tokens.provider.4b7a15')}</dt>
        <dd style={{ margin: 0 }}>{format(number(usage?.outputTokens))}</dd>
        <dt>{uiText('components.cost.3f2c8b')}</dt>
        <dd style={{ margin: 0 }}>{cost}</dd>
        <dt>{uiText('components.output.tokens.in.measured.interval.1b7796')}</dt>
        <dd style={{ margin: 0 }}>{format(output)}</dd>
        <dt>{uiText('components.measured.emission.interval.046dad')}</dt>
        <dd style={{ margin: 0 }}>{format(interval, ' ms')}</dd>
      </dl>
      <p style={{ margin: '8px 0' }}>{uiText('components.source.provider.reported.tokens.timing.observed.locally.by.lilka.9ffe48')}</p>
    </details>
  );
}
