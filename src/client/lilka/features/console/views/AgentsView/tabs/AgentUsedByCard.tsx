// @ts-nocheck
import { useMemo } from 'react';
import { Card } from '@/client/lilka/components/molecules/Card';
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
    return agencies.filter((a) => (a.steps ?? []).some((s) => s.agent?.id === agentId));
  }, [agencies, agentId]);

  return (
    <Card title="Usado por" subtitle="Agências que invocam este agente">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {agenciesQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5, padding: '6px 8px' }}>Carregando…</div>}
        {!agenciesQuery.isLoading && matches.length === 0 && (
          <div style={{ color: 'var(--lk-fg-3)', fontSize: 11.5, padding: '6px 8px' }}>Nenhuma agência usa este agente ainda.</div>
        )}
        {matches.map((agency) => (
          <div
            key={agency.id}
            style={{
              padding: '6px 8px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 6,
              fontSize: 11.5,
            }}
          >
            <div style={{ color: 'var(--lk-fg)', fontWeight: 500 }}>{agency.name}</div>
            {agency.description && <div style={{ color: 'var(--lk-fg-3)', fontSize: 10.5, marginTop: 2 }}>{agency.description}</div>}
          </div>
        ))}
      </div>
    </Card>
  );
}
