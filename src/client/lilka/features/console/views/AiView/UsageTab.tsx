import type { CSSProperties } from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

const summaryStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  overflow: 'hidden',
};

const metricStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 3,
  padding: '12px 14px',
  borderRight: '1px solid var(--lk-divider)',
};

const tableStyle: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 12,
};

const cellStyle: CSSProperties = {
  padding: '9px 12px',
  borderTop: '1px solid var(--lk-divider)',
  textAlign: 'right',
  whiteSpace: 'nowrap',
};

export function UsageTab() {
  const usage = trpc.modelRouter.queryAiUsage.useQuery(undefined, { refetchInterval: 30_000 });

  if (usage.isLoading) return <InlineStatus compact>{uiText('console.loading.recorded.usage.cb8e33')}</InlineStatus>;
  if (usage.isError)
    return (
      <InlineStatus tone="error">
        {uiText('console.could.not.load.usage.652e8c')}{' '}
        <button type="button" onClick={() => void usage.refetch()}>
          {uiText('harness.implementation.ui.01')}
        </button>
        <details>
          <summary>{uiText('harness.implementation.ui.23')}</summary>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{usage.error?.message}</pre>
        </details>
      </InlineStatus>
    );
  if (!usage.data || usage.data.calls === 0) {
    return (
      <EmptyState
        icon="Activity"
        title={uiText('console.no.recorded.usage.1d1560')}
        description={uiText('console.completed.calls.will.appear.here.grouped.by.provider.and.8dd81a')}
        density="inline"
      />
    );
  }

  return (
    <Stack gap={16}>
      <InlineStatus>{uiText('qa.usage.coverage')}</InlineStatus>
      <section style={summaryStyle} aria-label={uiText('console.ai.usage.summary.33f38c')}>
        <Metric label={uiText('components.calls.c85faf')} value={formatNumber(usage.data.calls)} />
        <Metric label={uiText('qa.usage.unmeasured')} value={formatNumber(usage.data.unmeasuredCalls)} />
        <Metric label={uiText('console.hook.calls')} value={formatNumber(usage.data.hookCalls)} />
        <Metric label={uiText('console.input.tokens.c4cc97')} value={formatCompactNumber(usage.data.inputTokens)} />
        <Metric label={uiText('console.output.tokens.ba01b3')} value={formatCompactNumber(usage.data.outputTokens)} />
        <Metric label={uiText('components.total.tokens.466f2e')} value={formatCompactNumber(usage.data.totalTokens)} />
        <Metric label={uiText('components.recorded.cost.8cad95')} value={formatCost(usage.data)} />
        <Metric label={uiText('components.local.calls.7005a2')} value={formatNumber(usage.data.localCalls)} />
        <Metric label={uiText('console.no.price.6a7668')} value={formatNumber(usage.data.unpricedCalls)} />
      </section>

      {usage.data.providers.map((provider) => (
        <Card
          key={provider.providerId ?? provider.providerName}
          title={provider.providerName}
          subtitle={uiText('console.calls.tokens.13abaf', { value0: formatNumber(provider.calls), value1: formatCompactNumber(provider.totalTokens) })}
          pad={false}
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead>
                <tr style={{ color: 'var(--lk-fg-3)', fontSize: 11 }}>
                  <th style={{ ...cellStyle, borderTop: 0, textAlign: 'left' }}>{uiText('console.model.b3a01b')}</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>{uiText('components.calls.c85faf')}</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>{uiText('components.input.73f831')}</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>{uiText('components.output.70db5e')}</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Cache</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>{uiText('components.reasoning.b25905')}</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Total</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>{uiText('components.cost.3f2c8b')}</th>
                </tr>
              </thead>
              <tbody>
                {provider.models.map((model) => (
                  <tr key={model.modelId ?? model.modelName}>
                    <td style={{ ...cellStyle, textAlign: 'left', whiteSpace: 'normal', minWidth: 180 }}>
                      <span className="lk-mono" style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                        {model.modelName}
                      </span>
                    </td>
                    <td style={cellStyle}>{formatNumber(model.calls)}</td>
                    <td style={cellStyle}>{formatCompactNumber(model.inputTokens)}</td>
                    <td style={cellStyle}>{formatCompactNumber(model.outputTokens)}</td>
                    <td style={cellStyle}>{formatCompactNumber(model.cachedInputTokens)}</td>
                    <td style={cellStyle}>{formatCompactNumber(model.reasoningTokens)}</td>
                    <td style={{ ...cellStyle, fontWeight: 600 }}>{formatCompactNumber(model.totalTokens)}</td>
                    <td style={cellStyle}>{formatCost(model)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </Stack>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div style={metricStyle}>
      <Text as="span" tone="muted" style={{ fontSize: 10.5 }}>{label}</Text>
      <Text as="strong" size={15} style={{ fontWeight: 650 }}>{value}</Text>
    </div>
  );
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat(UI_LOCALE).format(value);
}

function formatCompactNumber(value: number | null): string {
  if (value == null) return uiText('console.unavailable.3599af');
  return new Intl.NumberFormat(UI_LOCALE, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: value < 0.01 ? 4 : 2, maximumFractionDigits: 4 }).format(
    value,
  );
}

function formatCost(value: { costUsd: number | null; localCalls: number; pricedCalls: number; unpricedCalls: number }): string {
  if (value.unpricedCalls > 0 || value.costUsd == null) return uiText('console.unavailable.3599af');
  if (value.pricedCalls > 0) return formatUsd(value.costUsd);
  if (value.localCalls > 0) return 'Local';
  return '—';
}
