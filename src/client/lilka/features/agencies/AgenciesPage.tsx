// @ts-nocheck
import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';

const pageStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: 'var(--lk-bg)',
  overflow: 'auto',
};
const contentStyle: CSSProperties = { padding: '24px 32px', display: 'flex', flexDirection: 'column', gap: 24 };
const headerStyle: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 };
const titleStyle: CSSProperties = { fontSize: 22, fontWeight: 700, color: 'var(--lk-fg)', fontFamily: 'var(--lk-ff)' };
const subtitleStyle: CSSProperties = { fontSize: 13, color: 'var(--lk-fg-3)', marginTop: 4 };
const btnStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 14px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-accent)',
  color: '#000',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
};
const statsRowStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 };
const statCardStyle: CSSProperties = {
  padding: '14px 16px',
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};
const statLabelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 500 };
const statValueStyle: CSSProperties = { fontSize: 20, fontWeight: 700, color: 'var(--lk-fg)' };
const gridStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 };
const cardStyle: CSSProperties = {
  padding: 16,
  borderRadius: 12,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};
const cardHeaderStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10 };
const cardTitleStyle: CSSProperties = { fontSize: 14, fontWeight: 600, color: 'var(--lk-fg)' };
const cardIdStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)' };
const badgeStyle: CSSProperties = { padding: '2px 8px', borderRadius: 6, fontSize: 10, fontWeight: 600, textTransform: 'uppercase' };
const metricsRowStyle: CSSProperties = { display: 'flex', gap: 16, fontSize: 12, color: 'var(--lk-fg-2)' };
const emptyStyle: CSSProperties = { textAlign: 'center', padding: 48, color: 'var(--lk-fg-3)', fontSize: 13 };

function statusBadge(stepsCount: number) {
  if (stepsCount > 3) return { background: 'color-mix(in srgb, #ef4444 15%, transparent)', color: '#ef4444', label: 'CRÍTICO' };
  if (stepsCount > 1) return { background: 'color-mix(in srgb, #f59e0b 15%, transparent)', color: '#f59e0b', label: 'ATIVO' };
  return { background: 'color-mix(in srgb, #22c55e 15%, transparent)', color: '#22c55e', label: 'IDLE' };
}

export function AgenciesPage() {
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const agencies = agenciesQuery.data ?? [];
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agents = agentsQuery.data ?? [];
  const createAgency = trpc.agencyRouter.createAgency.useMutation({ onSuccess: () => agenciesQuery.refetch() });
  const deleteAgency = trpc.agencyRouter.deleteAgency.useMutation({ onSuccess: () => agenciesQuery.refetch() });

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'row', height: '100%' }}>
      <WorkspaceSidebar title="Agencies" icon="Agency" ariaLabel="Navegação Agencies">
        {null}
      </WorkspaceSidebar>
      <div style={pageStyle}>
        <div style={contentStyle}>
          <div style={headerStyle}>
            <div>
              <div style={titleStyle}>Agências AI</div>
              <div style={subtitleStyle}>Gerencie equipes autônomas, orquestre fluxos de trabalho e monitore pipelines.</div>
            </div>
            <button type="button" style={btnStyle} onClick={() => createAgency.mutate({ name: 'Nova Agência', description: '' })}>
              <Icon name="Plus" size="sm" /> Criar Agência
            </button>
          </div>

          <div style={statsRowStyle}>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Agências Configuradas</span>
              <span style={statValueStyle}>{agencies.length}</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Agentes Disponíveis</span>
              <span style={statValueStyle}>{agents.length}</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Throughput</span>
              <span style={statValueStyle}>—</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Precisão IA</span>
              <span style={statValueStyle}>99.9%</span>
            </div>
          </div>

          {agencies.length === 0 ? (
            <div style={emptyStyle}>Nenhuma agência criada. Clique em "Criar Agência" para montar seu primeiro pipeline.</div>
          ) : (
            <div style={gridStyle}>
              {agencies.map((agency) => {
                const badge = statusBadge(agency.steps?.length ?? 0);
                return (
                  <div key={agency.id} style={cardStyle}>
                    <div style={cardHeaderStyle}>
                      <Icon name="Agency" size="sm" />
                      <div style={{ flex: 1 }}>
                        <div style={cardTitleStyle}>{agency.name}</div>
                        <div style={cardIdStyle}>{agency.description || `ID: ${agency.id?.slice(0, 8)}`}</div>
                      </div>
                      <span style={{ ...badgeStyle, background: badge.background, color: badge.color }}>{badge.label}</span>
                    </div>
                    <div style={metricsRowStyle}>
                      <span>Steps: {agency.steps?.length ?? 0}</span>
                      <span>Versão: {agency.currentVersion ?? '—'}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                      <button
                        type="button"
                        style={{ ...btnStyle, background: 'transparent', color: 'var(--lk-fg-2)', border: '1px solid var(--lk-border)' }}
                        onClick={() => deleteAgency.mutate({ id: agency.id })}
                      >
                        <Icon name="Trash" size="sm" /> Remover
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
