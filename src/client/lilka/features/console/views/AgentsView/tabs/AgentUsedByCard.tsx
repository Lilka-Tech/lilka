import { useMemo } from 'react';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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
    <CollapsibleCard defaultExpanded={false} title="Usado por" subtitle="Agências que invocam este agente">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {agenciesQuery.isLoading ? <InlineStatus compact>Carregando agências vinculadas a este agente.</InlineStatus> : null}
        {agenciesQuery.isError ? (
          <InlineStatus tone="error" compact>
            Não foi possível carregar as agências. {agenciesQuery.error?.message ?? 'Atualize a Console depois de verificar o servidor local.'}
          </InlineStatus>
        ) : null}
        {!agenciesQuery.isLoading && !agenciesQuery.isError && matches.length === 0 ? (
          <EmptyState
            icon="Agents"
            title="Nenhuma agência usa este agente"
            description="Quando uma etapa de agência apontar para este agente, o vínculo aparece aqui."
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
