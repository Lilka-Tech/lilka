import { Card } from '@/client/lilka/components/molecules/Card';
import { trpc } from '@/client/lilka/service';

export interface AgentUsageCardProps {
  agentId: string;
}

/**
 * AgentUsageCard — last-7-days execution count + cost/tokens. Drives the
 * "Uso" panel in ConfigTab. Relies on `taskRouter.queryAgentUsage` which
 * aggregates `TaskEntity.tokensUsed` / `costUsd` / `durationMs` fields
 * populated by the AI pipeline.
 */
export function AgentUsageCard({ agentId }: AgentUsageCardProps) {
  const usageQuery = trpc.tasksRouter.queryAgentUsage.useQuery({ agentId, days: 7 });
  const data = usageQuery.data;

  const runs = data?.executions ?? 0;
  const tokens = data?.tokensTotal ?? 0;
  const costUsd = data?.costUsdTotal ?? 0;
  const empty = !usageQuery.isLoading && runs === 0;

  return (
    <Card title="Uso (últimos 7 dias)" pad={false}>
      <div style={{ padding: '14px 16px 10px' }}>
        <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: -0.5 }}>{usageQuery.isLoading ? '…' : runs.toLocaleString()}</div>
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>execuções</div>
      </div>
      {!empty && !usageQuery.isLoading && (
        <div style={{ display: 'flex', gap: 12, padding: '0 16px 14px', fontSize: 11, color: 'var(--lk-fg-3)' }}>
          <span>
            <strong style={{ color: 'var(--lk-fg-2)' }}>{tokens.toLocaleString()}</strong> tokens
          </span>
          <span>
            <strong style={{ color: 'var(--lk-fg-2)' }}>${costUsd.toFixed(2)}</strong>
          </span>
        </div>
      )}
      {empty && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 16px 16px',
            height: 60,
            fontSize: 11,
            color: 'var(--lk-fg-4)',
            fontStyle: 'italic',
          }}
        >
          Nenhuma execução neste intervalo.
        </div>
      )}
    </Card>
  );
}
