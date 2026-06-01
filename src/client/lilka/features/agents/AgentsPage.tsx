// @ts-nocheck
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { isBuiltInChatAgent } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentConfigView } from '@/client/lilka/features/console/views/AgentsView/AgentConfigView';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { AgentsSidebar } from '@/client/lilka/features/chat/components/AgentsSidebar';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  height: '100%',
  background: 'var(--lk-bg)',
};

const mainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 32,
  color: 'var(--lk-fg-3)',
  fontSize: 13,
};

export function AgentsPage() {
  const utils = trpc.useUtils();
  const { toast, showSuccess, showInfo, hideToast } = useToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data]);
  const managedAgents = useMemo(() => agents.filter((agent) => !isBuiltInChatAgent(agent)), [agents]);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [agentToDelete, setAgentToDelete] = useState(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({ surface: 'chat' }, { staleTime: 30_000 });
  const conversationCountByAgentId = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const conversation of conversationsQuery.data ?? []) {
      if (conversation.kind === 'agent' && conversation.targetId) counts[conversation.targetId] = (counts[conversation.targetId] ?? 0) + 1;
    }
    return counts;
  }, [conversationsQuery.data]);

  const deleteAgentMutation = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: () => {
      setDeleteError(null);
      showInfo('Agente removido');
      const remaining = managedAgents.filter((agent) => agent.id !== agentToDelete?.id);
      setActiveAgentId(remaining[0]?.id ?? null);
      setAgentToDelete(null);
      void utils.agentRouter.queryAgents.invalidate();
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir agente.'),
  });

  useEffect(() => {
    if (managedAgents.length === 0) {
      if (activeAgentId) setActiveAgentId(null);
      return;
    }
    if (!activeAgentId || !managedAgents.some((agent) => agent.id === activeAgentId)) {
      setActiveAgentId(managedAgents[0]?.id ?? null);
    }
  }, [activeAgentId, managedAgents]);

  const activeAgent = managedAgents.find((agent) => agent.id === activeAgentId) ?? null;

  return (
    <div style={rootStyle}>
      <WorkspaceSidebar title="Agents" icon="Agents" ariaLabel="Navegação Agents">
        <AgentsSidebar
          agents={managedAgents}
          activeAgentId={activeAgentId}
          onSelectAgent={setActiveAgentId}
          onNewAgent={() => setNewAgentOpen(true)}
          isLoading={agentsQuery.isLoading}
          conversationCountByAgentId={conversationCountByAgentId}
        />
      </WorkspaceSidebar>
      <main style={mainStyle} aria-label="Gerenciamento de agentes">
        {activeAgent ? (
          <AgentConfigView
            key={activeAgent.id}
            agent={activeAgent}
            onSelectAgent={setActiveAgentId}
            onRequestDelete={(agent) => {
              setDeleteError(null);
              setAgentToDelete(agent);
            }}
            isDeleting={deleteAgentMutation.isPending}
          />
        ) : (
          <div style={emptyStyle}>{agentsQuery.isLoading ? 'Carregando agentes.' : 'Nenhum agente gerenciável disponível.'}</div>
        )}
      </main>

      <ToastRenderer toast={toast} hideToast={hideToast} />
      {newAgentOpen && (
        <NewAgentDialog
          onClose={() => setNewAgentOpen(false)}
          onCreated={(agentId) => {
            setActiveAgentId(agentId);
            setNewAgentOpen(false);
            showSuccess('Agente criado');
          }}
        />
      )}
      <ConfirmDialog
        isOpen={Boolean(agentToDelete)}
        title="Excluir agente"
        message={`Tem certeza que deseja excluir "${agentToDelete?.name || 'este agente'}"? Esta ação não pode ser desfeita.`}
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        variant="danger"
        isPending={deleteAgentMutation.isPending}
        errorMessage={deleteError}
        onConfirm={() => agentToDelete && deleteAgentMutation.mutate({ id: agentToDelete.id })}
        onCancel={() => {
          setAgentToDelete(null);
          setDeleteError(null);
        }}
      />
    </div>
  );
}
