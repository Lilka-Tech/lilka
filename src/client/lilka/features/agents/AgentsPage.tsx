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
const chipRowStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 4 };
const chipStyle: CSSProperties = {
  padding: '2px 8px',
  borderRadius: 6,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  fontSize: 10.5,
  fontWeight: 500,
};
const metricsRowStyle: CSSProperties = { display: 'flex', gap: 16, fontSize: 12, color: 'var(--lk-fg-2)' };
const emptyStyle: CSSProperties = { textAlign: 'center', padding: 48, color: 'var(--lk-fg-3)', fontSize: 13 };

export function AgentsPage() {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agents = agentsQuery.data ?? [];
  const deleteAgent = trpc.agentRouter.deleteAgent.useMutation({ onSuccess: () => agentsQuery.refetch() });
  const createAgent = trpc.agentRouter.createAgent.useMutation({ onSuccess: () => agentsQuery.refetch() });

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'row', height: '100%' }}>
      <WorkspaceSidebar title="Agents" icon="Agents" ariaLabel="Navegação Agents">
        {null}
      </WorkspaceSidebar>
      <div style={pageStyle}>
        <div style={contentStyle}>
          <div style={headerStyle}>
            <div>
              <div style={titleStyle}>Seus Agentes</div>
              <div style={subtitleStyle}>Gerencie e monitore o desempenho de suas instâncias de IA especializadas.</div>
            </div>
            <button type="button" style={btnStyle} onClick={() => createAgent.mutate({ name: 'Novo Agente', modelId: '', systemPrompt: '' })}>
              <Icon name="Plus" size="sm" /> Criar Novo Agente
            </button>
          </div>

          <div style={statsRowStyle}>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Agentes Ativos</span>
              <span style={statValueStyle}>{agents.length}</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Tokens / Seg</span>
              <span style={statValueStyle}>—</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Custo Estimado</span>
              <span style={statValueStyle}>—</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Uptime Global</span>
              <span style={statValueStyle}>99.9%</span>
            </div>
          </div>

          {agents.length === 0 ? (
            <div style={emptyStyle}>Nenhum agente criado ainda. Clique em "Criar Novo Agente" para começar.</div>
          ) : (
            <div style={gridStyle}>
              {agents.map((agent) => (
                <div key={agent.id} style={cardStyle}>
                  <div style={cardHeaderStyle}>
                    <Icon name="Agents" size="sm" />
                    <div>
                      <div style={cardTitleStyle}>{agent.name}</div>
                      <div style={cardIdStyle}>ID: {agent.id?.slice(0, 8)}</div>
                    </div>
                  </div>
                  {agent.skills?.length > 0 && (
                    <div style={chipRowStyle}>
                      {agent.skills.slice(0, 3).map((s) => (
                        <span key={s.id ?? s.name} style={chipStyle}>
                          {s.name}
                        </span>
                      ))}
                    </div>
                  )}
                  <div style={metricsRowStyle}>
                    <span>Modelo: {agent.modelId || '—'}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <button
                      type="button"
                      style={{ ...btnStyle, background: 'transparent', color: 'var(--lk-fg-2)', border: '1px solid var(--lk-border)' }}
                      onClick={() => deleteAgent.mutate({ id: agent.id })}
                    >
                      <Icon name="Trash" size="sm" /> Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
