import type { CSSProperties } from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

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

  if (usage.isLoading) return <InlineStatus compact>Carregando uso registrado.</InlineStatus>;
  if (usage.isError) return <InlineStatus tone="error">Não foi possível carregar o uso. {usage.error?.message}</InlineStatus>;
  if (!usage.data || usage.data.calls === 0) {
    return (
      <EmptyState
        icon="Activity"
        title="Nenhum uso registrado"
        description="As chamadas concluídas aparecerão aqui agrupadas por provider e modelo."
        density="inline"
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section style={summaryStyle} aria-label="Resumo de uso de AI">
        <Metric label="Chamadas" value={formatNumber(usage.data.calls)} />
        <Metric label="Tokens de entrada" value={formatCompactNumber(usage.data.inputTokens)} />
        <Metric label="Tokens de saída" value={formatCompactNumber(usage.data.outputTokens)} />
        <Metric label="Tokens totais" value={formatCompactNumber(usage.data.totalTokens)} />
        <Metric label="Custo registrado" value={formatCost(usage.data)} />
        <Metric label="Chamadas locais" value={formatNumber(usage.data.localCalls)} />
        <Metric label="Sem preço" value={formatNumber(usage.data.unpricedCalls)} />
      </section>

      {usage.data.providers.map((provider) => (
        <Card
          key={provider.providerId ?? provider.providerName}
          title={provider.providerName}
          subtitle={`${formatNumber(provider.calls)} chamadas · ${formatCompactNumber(provider.totalTokens)} tokens`}
          pad={false}
        >
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead>
                <tr style={{ color: 'var(--lk-fg-3)', fontSize: 11 }}>
                  <th style={{ ...cellStyle, borderTop: 0, textAlign: 'left' }}>Modelo</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Chamadas</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Entrada</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Saída</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Cache</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Raciocínio</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Total</th>
                  <th style={{ ...cellStyle, borderTop: 0 }}>Custo</th>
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
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div style={metricStyle}>
      <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{label}</span>
      <strong style={{ fontSize: 15, fontWeight: 650 }}>{value}</strong>
    </div>
  );
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: value < 0.01 ? 4 : 2, maximumFractionDigits: 4 }).format(
    value,
  );
}

function formatCost(value: { costUsd: number | null; localCalls: number; pricedCalls: number; unpricedCalls: number }): string {
  if (value.unpricedCalls > 0 || value.costUsd == null) return 'Indisponível';
  if (value.pricedCalls > 0) return formatUsd(value.costUsd);
  if (value.localCalls > 0) return 'Local';
  return '—';
}
