import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export interface AgentUsageCardProps {
  agentId: string;
}

/**
 * AgentUsageCard — last-7-days execution count + token usage. Drives the
 * "Uso" panel in ConfigTab. Relies on `taskRouter.queryAgentUsage` which
 * aggregates `TaskEntity.tokensUsed` fields populated by the AI pipeline.
 */
export function AgentUsageCard({ agentId }: AgentUsageCardProps) {
  const usageQuery = trpc.taskRouter.queryAgentUsage.useQuery({ agentId, days: 7 });
  const data = usageQuery.data;

  const runs = data?.executions ?? 0;
  const tokens = data?.tokensTotal ?? 0;
  const empty = !usageQuery.isLoading && runs === 0;
  const formatter = new Intl.NumberFormat(UI_LOCALE);
  const costLabel = data?.unpricedExecutions
    ? uiText('console.cost.unavailable.3316d2')
    : data?.pricedExecutions
      ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(data.costUsdTotal ?? 0)
      : data?.localExecutions
        ? 'Local'
        : null;

  return (
    <CollapsibleCard defaultExpanded={false} title={uiText('console.usage.last.7.days.b3dec0')} pad={false}>
      {usageQuery.isLoading ? (
        <div style={{ padding: 12 }}>
          <InlineStatus compact>{uiText('console.loading.usage.for.the.last.7.days.9124ed')}</InlineStatus>
        </div>
      ) : usageQuery.isError ? (
        <div style={{ padding: 12 }}>
          <InlineStatus tone="error" compact>
            {uiText('console.could.not.load.this.agent.s.usage.ef4aae')} {usageQuery.error?.message ?? uiText('console.try.refreshing.the.console.aef4ff')}
          </InlineStatus>
        </div>
      ) : empty ? (
        <EmptyState
          icon="Clock"
          title={uiText('console.no.recent.runs.4d9c6c')}
          description={uiText('console.when.this.agent.runs.tasks.the.run.and.token.3e569c')}
          density="inline"
          role="status"
        />
      ) : (
        <>
          <div style={{ padding: '14px 16px 10px' }}>
            <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: 0 }}>{formatter.format(runs)}</div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('console.runs.848e94')}</div>
          </div>
          <div style={{ display: 'flex', gap: 12, padding: '0 16px 14px', fontSize: 11, color: 'var(--lk-fg-3)', flexWrap: 'wrap' }}>
            <span>
              <strong style={{ color: 'var(--lk-fg-2)' }}>{formatter.format(tokens)}</strong> tokens
            </span>
            {costLabel ? <span>{costLabel}</span> : null}
          </div>
        </>
      )}
    </CollapsibleCard>
  );
}
