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
  enterprise: 'var(--lk-accent)',
  subscription: 'var(--lk-info)',
  metered: 'var(--lk-run)',
  free: 'var(--lk-ok)',
  local: 'var(--lk-fg-3)',
  unknown: 'var(--lk-border-strong)',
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
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);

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

  const activeBucket = useMemo(() => {
    if (series.length === 0) return null;
    if (selectedBucketKey) {
      const found = series.find((b) => b.bucket === selectedBucketKey);
      if (found) return found;
    }
    for (let i = series.length - 1; i >= 0; i -= 1) {
      const item = series[i];
      if (item && bucketTotal(item, metric) > 0) return item;
    }
    return series[series.length - 1] ?? null;
  }, [series, selectedBucketKey, metric]);

  const metricToggle = (
    <fieldset className={styles.rangeGroup} aria-label={uiText('usage.chart.metricAria')}>
      <button
        type="button"
        aria-pressed={metric === 'usd'}
        className={metric === 'usd' ? `${styles.rangeBtn} ${styles.rangeBtnActive}` : styles.rangeBtn}
        onClick={() => onMetricChange('usd')}
      >
        {uiText('usage.chart.metricUsd')}
      </button>
      <button
        type="button"
        aria-pressed={metric === 'tokens'}
        className={metric === 'tokens' ? `${styles.rangeBtn} ${styles.rangeBtnActive}` : styles.rangeBtn}
        onClick={() => onMetricChange('tokens')}
      >
        {uiText('usage.chart.metricTokens')}
      </button>
    </fieldset>
  );

  const labelStep = series.length > 8 ? Math.ceil(series.length / 8) : 1;
  const colWidth = series.length > 0 ? PLOT_WIDTH / series.length : PLOT_WIDTH;
  const barWidth = Math.max(4, Math.min(34, colWidth * 0.68));
  const yTicks = [0, 0.5, 1];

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

          <div className={styles.chartSvgWrap}>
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
                const isSelected = activeBucket?.bucket === bucket.bucket;
                const { segments } = computeBarSegments(bucket, metric, maxValue, barX, barWidth);
                const showXLabel = index % labelStep === 0 || index === series.length - 1;

                return (
                  <g key={bucket.bucket}>
                    {isSelected ? (
                      <rect
                        x={colX + 1}
                        y={PAD_TOP}
                        width={Math.max(2, colWidth - 2)}
                        height={PLOT_HEIGHT}
                        rx={3}
                        fill="var(--lk-accent-soft)"
                        opacity={0.45}
                      />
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
          </div>

          <div className={styles.chartBucketSelector}>
            {series.map((bucket) => {
              const active = activeBucket?.bucket === bucket.bucket;
              return (
                <button
                  key={bucket.bucket}
                  type="button"
                  aria-pressed={active}
                  className={active ? `${styles.chartBucketBtn} ${styles.chartBucketBtnActive}` : styles.chartBucketBtn}
                  onMouseEnter={() => setSelectedBucketKey(bucket.bucket)}
                  onFocus={() => setSelectedBucketKey(bucket.bucket)}
                  onClick={() => setSelectedBucketKey(bucket.bucket)}
                >
                  {bucket.bucket.length > 7 ? bucket.bucket.slice(5) : bucket.bucket}
                </button>
              );
            })}
          </div>

          {activeBucket ? (
            <div className={styles.chartDetail}>
              <div className={styles.chartDetailPrimary}>
                <span className={styles.chartDetailBucket}>{activeBucket.bucket}</span>
                <span>
                  {uiText('usage.table.apiEquiv')}: <strong>{formatUsd(activeBucket.apiEquivUsd)}</strong>
                </span>
                <span>
                  {uiText('usage.table.apiSpend')}: <strong>{formatUsd(activeBucket.meteredSpendUsd)}</strong>
                </span>
                <span>
                  {formatCompactTokens(activeBucket.totalTokens)} tok · {uiText('usage.chart.detailTurns', { count: formatInteger(activeBucket.requests) })}
                </span>
              </div>
              <div className={styles.chartDetailBreakdown}>
                {STACK_CATEGORIES.map((category) => {
                  const val = bucketCategoryValues(activeBucket, metric)[category] ?? 0;
                  if (val <= 0) return null;
                  return (
                    <span key={category} className={styles.legendItem}>
                      <span className={styles.legendSwatch} style={{ background: CATEGORY_COLORS[category] }} />
                      <span>
                        {billingCategoryLabel(category)} {formatAxisValue(val, metric)}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
