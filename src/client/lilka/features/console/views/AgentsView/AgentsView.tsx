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

const AGENTS_RAIL_W = 280;

const splitStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
  overflow: 'hidden',
};

const railStyle: CSSProperties = {
  width: AGENTS_RAIL_W,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  overflowY: 'auto',
};

const dialogBackdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  zIndex: 75,
};

const dialogStyle: CSSProperties = {
  width: 640,
  maxWidth: '92vw',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

interface NewAgentDialogProps {
  onClose: () => void;
  onCreated: (agentId: string) => void;
}

function NewAgentDialog({ onClose, onCreated }: NewAgentDialogProps) {
  const utils = trpc.useUtils();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('Você é um agente especializado. Responda de forma objetiva e útil.');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const createAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: (agent) => {
      void utils.agentRouter.queryAgents.invalidate();
      onCreated(agent.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message || 'Erro ao criar agente.');
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !createAgent.isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createAgent.isPending, onClose]);

  const handleSubmit = () => {
    setErrorMessage(null);
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    const trimmedSystemPrompt = systemPrompt.trim();

    if (!trimmedName) {
      setErrorMessage('Nome é obrigatório.');
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage('Descrição é obrigatória.');
      return;
    }
    if (!trimmedSystemPrompt) {
      setErrorMessage('System prompt é obrigatório.');
      return;
    }

    createAgent.mutate({
      name: trimmedName,
      description: trimmedDescription,
      systemPrompt: trimmedSystemPrompt,
      temperature: 0.7,
      topP: 0.95,
      maxTokens: 4096,
      frequencyPenalty: 0,
    });
  };

  return (
    <div style={dialogBackdropStyle}>
      <button
        type="button"
        aria-label="Fechar diálogo"
        onClick={() => !createAgent.isPending && onClose()}
        disabled={createAgent.isPending}
        style={backdropButtonStyle}
      />
      <div style={dialogStyle} role="dialog" aria-modal="true" aria-label="Novo agente">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name="Agents" size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>Novo agente</div>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Redator técnico" style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Descrição</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="O que este agente faz?"
              style={{ ...inputStyle, padding: '10px 12px', minHeight: 86, height: 'auto', resize: 'vertical', fontSize: 12 }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>System prompt</span>
            <textarea
              rows={6}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              style={{ ...inputStyle, padding: '10px 12px', minHeight: 150, height: 'auto', resize: 'vertical', fontSize: 12, lineHeight: 1.5 }}
            />
          </label>

          {errorMessage && <div style={{ color: 'var(--lk-err)', fontSize: 12 }}>{errorMessage}</div>}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--lk-border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button size="sm" onClick={onClose} disabled={createAgent.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={handleSubmit} disabled={createAgent.isPending}>
            {createAgent.isPending ? 'Criando...' : 'Criar agente'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * AgentsView — 232px rail (list of agents) + main `AgentConfigView` pane.
 * Auto-selects the first agent on first render.
 */
export function AgentsView({ onOpenSkills }: { onOpenSkills?: () => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [newAgentOpen, setNewAgentOpen] = useState(false);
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, overflow: 'hidden' }}>
            <Breadcrumb items={['Agentes', selected?.name ?? '…']} />
          </div>
        }
        right={
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setNewAgentOpen(true)}>
            Novo agente
          </Button>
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
          <AgentConfigView agent={selected} onSelectAgent={setSelectedId} onOpenSkills={onOpenSkills} />
        ) : (
          <div style={{ flex: 1, minWidth: 0, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-3)', fontSize: 13 }}>
            {agentsQuery.isLoading ? 'Carregando agentes…' : 'Selecione um agente.'}
          </div>
        )}
      </div>

      {newAgentOpen && <NewAgentDialog onClose={() => setNewAgentOpen(false)} onCreated={setSelectedId} />}
    </>
  );
}
