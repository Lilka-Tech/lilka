import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { TopBar, TopBarTitle } from '@/client/lilka/components/molecules/TopBar';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import { AgentConfigView } from './AgentConfigView';

const AGENTS_RAIL_W = 'clamp(220px, 24vw, 280px)';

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
  padding: 16,
  overflow: 'auto',
  zIndex: 75,
};

const dialogStyle: CSSProperties = {
  width: 640,
  maxWidth: '94vw',
  maxHeight: 'calc(100dvh - 32px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
  overflow: 'hidden',
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const dialogBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

interface NewAgentDialogProps {
  onClose: () => void;
  onCreated: (agentId: string) => void;
}

function NewAgentDialog({ onClose, onCreated }: NewAgentDialogProps) {
  const utils = trpc.useUtils();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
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
      emoji: emoji.trim() || undefined,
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

        <div style={dialogBodyStyle}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Redator técnico" style={inputStyle} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', textTransform: 'uppercase', letterSpacing: 0.6, fontWeight: 600 }}>Emoji</span>
            <input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="Opcional" maxLength={16} style={inputStyle} />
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
  const [pendingDelete, setPendingDelete] = useState<AgentResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const agents = agentsQuery.data ?? [];
  const deleteAgent = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: async (_, variables) => {
      await utils.agentRouter.queryAgents.invalidate();
      await agentsQuery.refetch();
      const nextAgent = agents.find((agent) => agent.id !== variables.id) ?? null;
      setSelectedId(nextAgent?.id ?? null);
      setPendingDelete(null);
      setDeleteError(null);
      setStatusMessage('Agente excluído.');
    },
    onError: (err) => {
      setDeleteError(err.message || 'Falha ao excluir agente.');
    },
  });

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
        title={<TopBarTitle icon="Agents" title="Agentes" subtitle="Configure identidade, modelo e capacidades." />}
        right={
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setNewAgentOpen(true)}>
            Novo agente
          </Button>
        }
      />

      <div style={splitStyle}>
        <aside style={railStyle} aria-label="Lista de agentes">
          <div style={{ padding: 12 }}>
            {statusMessage && <div style={{ color: 'var(--lk-ok)', fontSize: 12, padding: '0 0 10px 2px' }}>{statusMessage}</div>}
            <div style={{ position: 'relative' }}>
              <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
              <input placeholder="Buscar agente…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...inputStyle, paddingLeft: 28 }} />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', padding: '0 10px 12px', gap: 6 }}>
            {filtered.length === 0 && !agentsQuery.isLoading && (
              <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, padding: '6px 8px' }}>
                {agents.length === 0 ? 'Nenhum agente ainda.' : 'Nenhum agente encontrado.'}
              </div>
            )}
            {filtered.map((a) => {
              const active = a.id === selectedId;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedId(a.id)}
                  aria-current={active ? 'true' : undefined}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12,
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: `1px solid ${active ? 'var(--lk-border)' : 'transparent'}`,
                    background: active ? 'var(--lk-panel)' : 'transparent',
                    boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                    textAlign: 'left',
                    cursor: 'pointer',
                    width: '100%',
                  }}
                >
                  <EntityIdentityBadge kind="agent" name={a.name} emoji={a.emoji} size="sm" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 500,
                        fontSize: 13,
                        lineHeight: 1.35,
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
                        fontSize: 11.5,
                        lineHeight: 1.35,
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
          <AgentConfigView
            agent={selected}
            onSelectAgent={setSelectedId}
            onOpenSkills={onOpenSkills}
            onRequestDelete={(agent) => {
              setStatusMessage(null);
              setDeleteError(null);
              setPendingDelete(agent);
            }}
            isDeleting={deleteAgent.isPending && pendingDelete?.id === selected.id}
          />
        ) : (
          <div style={{ flex: 1, minWidth: 0, display: 'grid', placeItems: 'center', color: 'var(--lk-fg-3)', fontSize: 13 }}>
            {agentsQuery.isLoading ? 'Carregando agentes…' : 'Selecione um agente.'}
          </div>
        )}
      </div>

      {newAgentOpen && <NewAgentDialog onClose={() => setNewAgentOpen(false)} onCreated={setSelectedId} />}
      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Excluir agente?"
        message={pendingDelete ? `Isso remove "${pendingDelete.name}" e suas permissões configuradas.` : ''}
        confirmLabel="Excluir"
        variant="danger"
        isPending={deleteAgent.isPending}
        errorMessage={deleteError}
        onCancel={() => {
          if (deleteAgent.isPending) return;
          setPendingDelete(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteAgent.mutate({ id: pendingDelete.id });
        }}
      />
    </>
  );
}
