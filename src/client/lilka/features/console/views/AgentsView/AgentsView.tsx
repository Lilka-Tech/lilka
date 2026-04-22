import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Breadcrumb } from '@/client/lilka/components/molecules/Breadcrumb';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { pickAgentAvatar, pickAgentColor } from '@/client/lilka/features/console/components/FlowCanvas';
import { trpc } from '@/client/lilka/service';
import { AgentConfigView } from './AgentConfigView';

const AGENTS_RAIL_W = 232;

const splitStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
};

const railStyle: CSSProperties = {
  width: AGENTS_RAIL_W,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  overflowY: 'auto',
};

/**
 * AgentsView — 232px rail (list of agents) + main `AgentConfigView` pane.
 * Auto-selects the first agent on first render.
 */
export function AgentsView() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agents = agentsQuery.data ?? [];

  useEffect(() => {
    if (!selectedId && agents.length > 0) {
      setSelectedId(agents[0]?.id ?? null);
    }
  }, [agents, selectedId]);

  const filtered = agents.filter((a) => (search ? a.name.toLowerCase().includes(search.toLowerCase()) : true));
  const selected = agents.find((a) => a.id === selectedId) ?? null;

  return (
    <>
      <TopBar
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Breadcrumb items={['Agentes', selected?.name ?? '…']} />
          </div>
        }
        right={
          <>
            <Button size="sm" leftIcon={<Icon name="Filter" size="sm" />}>
              Filtrar
            </Button>
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />}>
              Novo agente
            </Button>
          </>
        }
      />

      <div style={splitStyle}>
        <aside style={railStyle} aria-label="Lista de agentes">
          <div style={{ padding: 10 }}>
            <div style={{ position: 'relative' }}>
              <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
              <input placeholder="Buscar agente…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...inputStyle, paddingLeft: 28 }} />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', padding: '0 8px 8px', gap: 2 }}>
            {filtered.length === 0 && !agentsQuery.isLoading && (
              <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, padding: '6px 8px' }}>
                {agents.length === 0 ? 'Nenhum agente ainda.' : 'Nenhum agente encontrado.'}
              </div>
            )}
            {filtered.map((a) => {
              const active = a.id === selectedId;
              const color = pickAgentColor(a.id);
              const avatar = pickAgentAvatar(a.name);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedId(a.id)}
                  aria-current={active ? 'true' : undefined}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: 8,
                    borderRadius: 6,
                    border: 0,
                    background: active ? 'var(--lk-panel)' : 'transparent',
                    boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                    textAlign: 'left',
                    cursor: 'pointer',
                    width: '100%',
                  }}
                >
                  <div
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 5,
                      background: color,
                      color: '#fff',
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: 13,
                      fontFamily: 'var(--lk-ff-mono)',
                      flexShrink: 0,
                    }}
                  >
                    {avatar}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 500,
                        fontSize: 12.5,
                        color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {a.name}
                    </div>
                    <div
                      style={{
                        fontSize: 10.5,
                        color: 'var(--lk-fg-3)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {a.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>
        {selected ? (
          <AgentConfigView agent={selected} />
        ) : (
          <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-3)', fontSize: 13 }}>
            {agentsQuery.isLoading ? 'Carregando agentes…' : 'Selecione um agente.'}
          </div>
        )}
      </div>
    </>
  );
}
