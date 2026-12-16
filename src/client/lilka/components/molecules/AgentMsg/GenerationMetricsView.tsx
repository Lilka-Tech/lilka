import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { metricNumber } from '@/client/lilka/lib/generation-metrics';
import styles from './GenerationMetricsView.module.css';
import { type MetricsUsage, resolveGenerationMetrics } from './resolve-generation-metrics';

const format = (value: number, decimals = 1) => new Intl.NumberFormat(UI_LOCALE, { maximumFractionDigits: decimals }).format(value);
const time = (value: number) => (value < 1000 ? `${format(value, 0)} ms` : `${format(value / 1000)} s`);

export function GenerationMetricsView(props: {
  telemetry?: unknown;
  usage?: MetricsUsage | null;
  duration?: string;
  outputText?: string;
  streaming: boolean;
  /** Forces metrics visible inside dedicated Detailed/Debug views regardless of clean-chat preference. */
  forceShow?: boolean;
}) {
  const preference = useConversationPresentation();
  if ((!preference?.showMetrics && !props.forceShow) || props.streaming) return null;
  const metrics = resolveGenerationMetrics(props);
  const costValue = metricNumber(props.usage?.costUsd);
  const cost =
    props.usage?.costStatus === 'local'
      ? uiText('components.local.no.per.token.charge.92b5c8')
      : props.usage?.costStatus !== 'unavailable' && costValue !== undefined
        ? `${props.usage?.costStatus === 'calculated' ? '≈ ' : ''}US$ ${costValue > 0 && costValue < 0.00000001 ? '< 0.00000001' : format(costValue, 8)}`
        : undefined;
  const rateTitle = uiText(`metrics.rate.${metrics.rateBasis}`);
  const tokenTitle = uiText(metrics.estimatedOutput ? 'metrics.tokens.estimated' : 'metrics.tokens.reported');
  const firstTitle = uiText(`metrics.first.${metrics.firstTokenBasis}`);
  const values = [
    ...(metrics.rate !== undefined
      ? [{ label: uiText('metrics.speed'), value: `${metrics.estimatedRate ? '≈ ' : ''}${format(metrics.rate)} tokens/s`, title: rateTitle }]
      : []),
    ...(metrics.output !== undefined
      ? [{ label: uiText('metrics.output'), value: `${metrics.estimatedOutput ? '≈ ' : ''}${format(metrics.output, 0)}`, title: tokenTitle }]
      : []),
    ...(metrics.firstToken !== undefined ? [{ label: uiText('metrics.first'), value: time(metrics.firstToken), title: firstTitle }] : []),
    ...(metrics.duration !== undefined ? [{ label: uiText('metrics.duration'), value: time(metrics.duration), title: uiText('metrics.duration.help') }] : []),
    ...(metrics.input !== undefined ? [{ label: uiText('metrics.input'), value: format(metrics.input, 0), title: uiText('metrics.input.help') }] : []),
    ...(cost !== undefined ? [{ label: uiText('components.cost.3f2c8b'), value: cost, title: uiText('metrics.cost.help') }] : []),
  ];
  return (
    <details className={styles.metrics} aria-label={uiText('components.generation.metrics.4d92a9')}>
      <summary className={styles.summary}>
        <span className={styles.heading}>
          <Icon name="Zap" size="sm" />
          {uiText('metrics.title')}
        </span>
        <span className={styles.highlights}>
          {metrics.rate !== undefined && (
            <span title={rateTitle}>
              {metrics.estimatedRate ? '≈ ' : ''}
              {format(metrics.rate)} <span className={styles.muted}>{uiText('ui.tokens.s.5cae4f')}</span>
            </span>
          )}
          {metrics.output !== undefined && (
            <span title={tokenTitle}>
              {metrics.estimatedOutput ? '≈ ' : ''}
              {format(metrics.output, 0)} <span className={styles.muted}>{uiText('metrics.tokens')}</span>
            </span>
          )}
          {metrics.firstToken !== undefined && (
            <span title={firstTitle}>
              {time(metrics.firstToken)} <span className={styles.muted}>{uiText('ui.ttft.df092b')}</span>
            </span>
          )}
          {metrics.duration !== undefined && (
            <span title={uiText('metrics.duration.help')}>
              {time(metrics.duration)} <span className={styles.muted}>{uiText('metrics.total')}</span>
            </span>
          )}
          {values.length === 0 && <span className={styles.muted}>{uiText('metrics.no.data')}</span>}
        </span>
        <span className={styles.chevron}>
          <Icon name="Chev" size="sm" />
        </span>
      </summary>
      <div className={styles.body}>
        <dl className={styles.grid}>
          {values.map((metric) => (
            <div key={metric.label} title={metric.title} className={styles.metric}>
              <dt>{metric.label}</dt>
              <dd>{metric.value}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.note}>
          {metrics.estimatedOutput ? uiText('metrics.tokens.estimated') : uiText('metrics.tokens.reported')}
          {metrics.rate !== undefined && ` ${rateTitle}`}
          {metrics.firstToken === undefined && ` ${uiText('metrics.first.missing')}`}
        </p>
      </div>
    </details>
  );
}
