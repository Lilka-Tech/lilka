import { BarChart3 } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

const fmt = new Intl.NumberFormat('pt-BR');
const periods = [7, 14, 30] as const;

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return fmt.format(n);
}

function fmtDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}min`;
}

const root: CSSProperties = { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'auto', padding: 20, gap: 20 };
const row: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 };
const card: CSSProperties = { padding: 16, borderRadius: 10, border: '1px solid var(--lk-border)', background: 'var(--lk-panel)' };
const cardLabel: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3 };
const cardValue: CSSProperties = { fontSize: 22, fontWeight: 700, color: 'var(--lk-fg)', marginTop: 4 };
const table: CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 13 };
const th: CSSProperties = {
  textAlign: 'left',
  padding: '8px 10px',
  borderBottom: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  fontSize: 11,
};
const td: CSSProperties = { padding: '8px 10px', borderBottom: '1px solid var(--lk-border)', color: 'var(--lk-fg-2)' };
const btnGroup: CSSProperties = { display: 'flex', gap: 6 };
const btn = (active: boolean): CSSProperties => ({
  padding: '6px 12px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 600,
  background: active ? 'var(--lk-accent-soft)' : 'transparent',
  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
});

export function AnalyticsView() {
  const [days, setDays] = useState<number>(7);
  const { data, isLoading, isError } = trpc.taskRouter.queryAnalyticsDashboard.useQuery({ days });

  if (isLoading)
    return (
      <div style={root}>
        <InlineStatus>Carregando analytics…</InlineStatus>
      </div>
    );
  if (isError)
    return (
      <div style={root}>
        <InlineStatus tone="error">Erro ao carregar analytics.</InlineStatus>
      </div>
    );
  if (!data)
    return (
      <div style={root}>
        <EmptyState icon={BarChart3} title="Sem dados" description="Nenhuma execução encontrada no período." />
      </div>
    );

  const { global: g, agents } = data;
  const sorted = [...agents].sort((a, b) => b.executions - a.executions);

  return (
    <section style={root} aria-label="Analytics">
      <div style={btnGroup}>
        {periods.map((p) => (
          <button key={p} type="button" style={btn(days === p)} onClick={() => setDays(p)}>
            {p}d
          </button>
        ))}
      </div>
      <div style={row}>
        <div style={card}>
          <div style={cardLabel}>Total Execuções</div>
          <div style={cardValue}>{fmt.format(g.totalExecutions)}</div>
        </div>
        <div style={card}>
          <div style={cardLabel}>Tokens Totais</div>
          <div style={cardValue}>{fmtTokens(g.totalTokens)}</div>
        </div>
        <div style={card}>
          <div style={cardLabel}>Duração Média</div>
          <div style={cardValue}>{fmtDuration(g.avgDurationMs)}</div>
        </div>
        <div style={card}>
          <div style={cardLabel}>Taxa de Sucesso</div>
          <div style={cardValue}>{(g.successRate * 100).toFixed(1)}%</div>
        </div>
      </div>
      {sorted.length === 0 ? (
        <EmptyState icon={BarChart3} title="Sem agentes" description="Nenhum agente executou no período." />
      ) : (
        <table style={table}>
          <thead>
            <tr>
              <th style={th}>Agente</th>
              <th style={th}>Execuções</th>
              <th style={th}>Concluídas</th>
              <th style={th}>Falhas</th>
              <th style={th}>Tokens</th>
              <th style={th}>Duração Média</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((a) => (
              <tr key={a.agentId}>
                <td style={{ ...td, fontWeight: 600, color: 'var(--lk-fg)' }}>{a.agentName}</td>
                <td style={td}>{fmt.format(a.executions)}</td>
                <td style={td}>{fmt.format(a.completedCount)}</td>
                <td style={td}>{fmt.format(a.failedCount)}</td>
                <td style={td}>{fmtTokens(a.tokensTotal)}</td>
                <td style={td}>{fmtDuration(a.avgDurationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
