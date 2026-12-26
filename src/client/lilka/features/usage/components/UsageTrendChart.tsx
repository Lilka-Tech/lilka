import { useMemo, useState } from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import { billingCategoryLabel, formatCompactTokens, formatInteger, formatUsd, type UsageTimeSeriesItem } from '../usageFormatters';

type ChartBillingCategory = keyof UsageTimeSeriesItem['byBillingCategoryUsd'];

export interface UsageTrendChartProps {
  series: UsageTimeSeriesItem[];
  metric: 'usd' | 'tokens';
  onMetricChange: (next: 'usd' | 'tokens') => void;
}

const STACK_CATEGORIES: readonly ChartBillingCategory[] = ['enterprise', 'subscription', 'metered', 'free', 'local', 'unknown'];

const CATEGORY_COLORS: Record<ChartBillingCategory, string> = {
  enterprise: 'var(--lk-fg)',
  subscription: 'var(--lk-fg-2)',
  metered: 'var(--lk-accent)',
  free: 'var(--lk-fg-3)',
  local: 'var(--lk-border-strong)',
  unknown: 'var(--lk-divider)',
};

const SVG_WIDTH = 720;
const SVG_HEIGHT = 196;
const PAD_LEFT = 56;
const PAD_RIGHT = 12;
const PAD_TOP = 14;
const PAD_BOTTOM = 26;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

function bucketCategoryValues(bucket: UsageTimeSeriesItem, metric: 'usd' | 'tokens') {
  return metric === 'usd' ? bucket.byBillingCategoryUsd : bucket.byBillingCategoryTokens;
}

function bucketTotal(bucket: UsageTimeSeriesItem, metric: 'usd' | 'tokens'): number {
  return metric === 'usd' ? bucket.apiEquivUsd : bucket.totalTokens;
}

function formatAxisValue(value: number, metric: 'usd' | 'tokens'): string {
  return metric === 'usd' ? formatUsd(value) : formatCompactTokens(value);
}

function computeBarSegments(bucket: UsageTimeSeriesItem, metric: 'usd' | 'tokens', maxVal: number, barX: number, barW: number) {
  const map = bucketCategoryValues(bucket, metric);
  const segments: Array<{ category: ChartBillingCategory; y: number; height: number; value: number }> = [];
  let cursorY = PAD_TOP + PLOT_HEIGHT;

  for (const category of STACK_CATEGORIES) {
    const value = map[category] ?? 0;
    if (value <= 0 || maxVal <= 0) continue;
    const height = Math.max(2, (value / maxVal) * PLOT_HEIGHT);
    const nextY = Math.max(PAD_TOP, cursorY - height);
    segments.push({ category, y: nextY, height: cursorY - nextY, value });
    cursorY = nextY;
  }

  return { barX, barW, segments };
}

export function UsageTrendChart({ series, metric, onMetricChange }: UsageTrendChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const activeCategories = useMemo(() => {
    const present = new Set<ChartBillingCategory>();
    for (const bucket of series) {
      const map = bucketCategoryValues(bucket, metric);
      for (const category of STACK_CATEGORIES) {
        if ((map[category] ?? 0) > 0) present.add(category);
      }
    }
    return present.size > 0 ? STACK_CATEGORIES.filter((cat) => present.has(cat)) : (['enterprise', 'subscription', 'metered', 'free'] as const);
  }, [series, metric]);

  const maxValue = useMemo(() => {
    let highest = 0;
    for (const bucket of series) {
      highest = Math.max(highest, bucketTotal(bucket, metric));
    }
    return highest;
  }, [series, metric]);

  const hoveredBucket = hoveredIndex !== null ? (series[hoveredIndex] ?? null) : null;

  const metricToggle = (
    <fieldset className={styles.segmentedGroup} aria-label={uiText('usage.chart.metricAria')}>
      <button
        type="button"
        aria-pressed={metric === 'usd'}
        className={metric === 'usd' ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
        onClick={() => onMetricChange('usd')}
      >
        {uiText('usage.chart.metricUsd')}
      </button>
      <button
        type="button"
        aria-pressed={metric === 'tokens'}
        className={metric === 'tokens' ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
        onClick={() => onMetricChange('tokens')}
      >
        {uiText('usage.chart.metricTokens')}
      </button>
    </fieldset>
  );

  const labelStep = series.length > 8 ? Math.ceil(series.length / 8) : 1;
  const colWidth = series.length > 0 ? PLOT_WIDTH / series.length : PLOT_WIDTH;
  const barWidth = Math.max(4, Math.min(34, colWidth * 0.64));
  const yTicks = [0, 0.5, 1];

  const tooltipLeftPct =
    hoveredIndex !== null && series.length > 0 ? Math.min(82, Math.max(18, ((PAD_LEFT + (hoveredIndex + 0.5) * colWidth) / SVG_WIDTH) * 100)) : 50;

  return (
    <Card title={metric === 'usd' ? uiText('usage.chart.titleUsd') : uiText('usage.chart.titleTokens')} right={metricToggle}>
      {series.length === 0 ? (
        <div className={styles.chartEmpty}>{uiText('usage.chart.empty')}</div>
      ) : (
        <div className={styles.chartWrap}>
          <div className={styles.chartLegend}>
            {activeCategories.map((category) => (
              <span key={category} className={styles.legendItem}>
                <span className={styles.legendSwatch} style={{ background: CATEGORY_COLORS[category] }} />
                <span>{billingCategoryLabel(category)}</span>
              </span>
            ))}
          </div>

          <div className={styles.chartStage}>
            <svg className={styles.chartSvg} viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`} role="img" aria-label={uiText('usage.chart.svgTitle')}>
              <title>{uiText('usage.chart.svgTitle')}</title>

              {yTicks.map((ratio) => {
                const y = PAD_TOP + PLOT_HEIGHT * (1 - ratio);
                const val = maxValue * ratio;
                return (
                  <g key={`ytick-${ratio}`}>
                    <line x1={PAD_LEFT} y1={y} x2={SVG_WIDTH - PAD_RIGHT} y2={y} className={styles.chartGridLine} />
                    <text x={PAD_LEFT - 6} y={y + 3} textAnchor="end" className={styles.chartAxisText}>
                      {formatAxisValue(val, metric)}
                    </text>
                  </g>
                );
              })}

              {series.map((bucket, index) => {
                const colX = PAD_LEFT + index * colWidth;
                const barX = colX + (colWidth - barWidth) / 2;
                const isHovered = hoveredIndex === index;
                const { segments } = computeBarSegments(bucket, metric, maxValue, barX, barWidth);
                const showXLabel = index % labelStep === 0 || index === series.length - 1;

                return (
                  <g key={bucket.bucket}>
                    {isHovered ? (
                      <rect x={colX} y={PAD_TOP} width={Math.max(2, colWidth)} height={PLOT_HEIGHT} rx={3} fill="var(--lk-bg-3)" opacity={0.75} />
                    ) : null}

                    {segments.map((seg) => (
                      <rect
                        key={`${bucket.bucket}-${seg.category}`}
                        x={barX}
                        y={seg.y}
                        width={barWidth}
                        height={seg.height}
                        rx={1.5}
                        fill={CATEGORY_COLORS[seg.category]}
                      />
                    ))}

                    {showXLabel ? (
                      <text x={colX + colWidth / 2} y={SVG_HEIGHT - 8} textAnchor="middle" className={styles.chartAxisText}>
                        {bucket.bucket.length > 7 ? bucket.bucket.slice(5) : bucket.bucket}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>

            <fieldset className={styles.chartHitLayer} aria-label={uiText('usage.chart.svgTitle')} onMouseLeave={() => setHoveredIndex(null)}>
              {series.map((bucket, index) => {
                const leftPct = ((PAD_LEFT + index * colWidth) / SVG_WIDTH) * 100;
                const widthPct = (colWidth / SVG_WIDTH) * 100;
                const barLabel = `${bucket.bucket}: ${formatAxisValue(bucketTotal(bucket, metric), metric)}, ${uiText('usage.chart.detailTurns', { count: formatInteger(bucket.requests) })}`;
                return (
                  <button
                    key={bucket.bucket}
                    type="button"
                    data-chart-bar={bucket.bucket}
                    className={styles.chartHitCol}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    aria-label={barLabel}
                    onMouseEnter={() => setHoveredIndex(index)}
                    onFocus={() => setHoveredIndex(index)}
                    onBlur={() => setHoveredIndex((curr) => (curr === index ? null : curr))}
                    onClick={() => setHoveredIndex((curr) => (curr === index ? null : index))}
                  />
                );
              })}
            </fieldset>

            {hoveredBucket ? (
              <div className={styles.chartTooltip} style={{ left: `${tooltipLeftPct}%` }} role="status">
                <div className={styles.chartTooltipHeader}>
                  <span className={styles.chartTooltipBucket}>{hoveredBucket.bucket}</span>
                  <span className={styles.chartTooltipCalls}>{uiText('usage.chart.detailTurns', { count: formatInteger(hoveredBucket.requests) })}</span>
                </div>
                <div className={styles.chartTooltipMetrics}>
                  <span>
                    {uiText('usage.kpi.apiEquivShort')}: <strong>{formatUsd(hoveredBucket.apiEquivUsd)}</strong>
                  </span>
                  <span>
                    {uiText('usage.kpi.spendShort')}: <strong>{formatUsd(hoveredBucket.meteredSpendUsd)}</strong>
                  </span>
                  <span>
                    {uiText('usage.kpi.tokensShort')}: <strong>{formatCompactTokens(hoveredBucket.totalTokens)}</strong>
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </Card>
  );
}
