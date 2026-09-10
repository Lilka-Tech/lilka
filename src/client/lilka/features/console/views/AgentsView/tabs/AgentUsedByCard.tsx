import { useMemo } from 'react';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export interface AgentUsedByCardProps {
  agentId: string;
}

/**
 * AgentUsedByCard — lists the agencies whose steps reference this agent.
 * Computed client-side from `agencyRouter.queryAgencies` by filtering
 * `agency.steps[].agentId === agentId`. Cheap enough without a dedicated
 * server endpoint for now.
 */
export function AgentUsedByCard({ agentId }: AgentUsedByCardProps) {
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const agencies = agenciesQuery.data ?? [];

  const matches = useMemo(() => {
    return agencies.filter((a) => ((a.steps ?? []) as Array<{ agent?: { id?: string } }>).some((s) => s.agent?.id === agentId));
  }, [agencies, agentId]);

  return (
    <CollapsibleCard defaultExpanded={false} title={uiText('components.used.by.69186b')} subtitle={uiText('console.agencies.that.invoke.this.agent.b2e397')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {agenciesQuery.isLoading ? <InlineStatus compact>{uiText('console.loading.agencies.linked.to.this.agent.c9ec2e')}</InlineStatus> : null}
        {agenciesQuery.isError ? (
          <InlineStatus tone="error" compact>
            {uiText('console.could.not.load.agencies.3ec037')}{' '}
            {agenciesQuery.error?.message ?? uiText('components.refresh.the.console.after.checking.the.local.server.c14b79')}
          </InlineStatus>
        ) : null}
        {!agenciesQuery.isLoading && !agenciesQuery.isError && matches.length === 0 ? (
          <EmptyState
            icon="Agents"
            title={uiText('console.no.agency.uses.this.agent.04ece9')}
            description={uiText('console.when.an.agency.step.references.this.agent.the.link.9dc7dc')}
            density="inline"
            role="status"
          />
        ) : null}
        {matches.map((agency) => (
          <div
            key={agency.id}
            style={{
              padding: '6px 8px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 6,
              fontSize: 11.5,
              minWidth: 0,
            }}
          >
            <div title={agency.name} style={{ color: 'var(--lk-fg)', fontWeight: 500, overflowWrap: 'anywhere' }}>
              {agency.name}
            </div>
            {agency.description && (
              <div title={agency.description} style={{ color: 'var(--lk-fg-3)', fontSize: 10.5, marginTop: 2, lineHeight: 1.4, overflowWrap: 'anywhere' }}>
                {agency.description}
              </div>
            )}
          </div>
        ))}
      </div>
    </CollapsibleCard>
  );
}
