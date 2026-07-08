import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AgentsSidebar } from '@/client/lilka/features/chat/components/AgentsSidebar';
import { AgentConfigView } from '@/client/lilka/features/console/views/AgentsView/AgentConfigView';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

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

const stateShellStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: 0,
  padding: 24,
};

const contentStackStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

const statusBarStyle: CSSProperties = {
  margin: '10px 14px 0',
};

function getAgentDisplayName(agent: AgentResponse | null): string {
  const name = typeof agent?.name === 'string' ? agent.name.trim() : '';
  return name || 'este agente';
}

function getDeleteMessage(agent: AgentResponse | null): string {
  const name = getAgentDisplayName(agent);
  return `Excluir "${name}"? Esta ação não pode ser desfeita.`;
}

export function AgentsPage() {
  const utils = trpc.useUtils();
  const { toast, showSuccess, showInfo, hideToast } = useToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data]);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [agentToDelete, setAgentToDelete] = useState<AgentResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteAgentMutation = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: () => {
      setDeleteError(null);
      showInfo('Agente removido');
      const remaining = agents.filter((agent) => agent.id !== agentToDelete?.id);
      setActiveAgentId(remaining[0]?.id ?? null);
      setAgentToDelete(null);
      void utils.agentRouter.queryAgents.invalidate();
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir agente.'),
  });

  useEffect(() => {
    if (agents.length === 0) {
      if (activeAgentId) setActiveAgentId(null);
      return;
    }
    if (!activeAgentId || !agents.some((agent) => agent.id === activeAgentId)) {
      setActiveAgentId(agents[0]?.id ?? null);
    }
  }, [activeAgentId, agents]);

  const activeAgent = agents.find((agent) => agent.id === activeAgentId) ?? null;
  const hasAgents = agents.length > 0;
  const shouldShowLoadingState = agentsQuery.isLoading && !hasAgents;
  const shouldShowErrorState = agentsQuery.isError && !hasAgents;

  return (
    <div style={rootStyle}>
      <WorkspaceSidebar
        title="Agents"
        icon="Agents"
        ariaLabel="Navegação Agents"
        headerAccessory={
          <Button variant="ghost" size="sm" iconOnly onClick={() => setNewAgentOpen(true)} aria-label="Novo agente" style={{ height: 28, width: 28 }}>
            <Icon name="Plus" size="sm" />
          </Button>
        }
      >
        <AgentsSidebar
          agents={agents}
          activeAgentId={activeAgentId}
          onSelectAgent={setActiveAgentId}
          onNewAgent={() => setNewAgentOpen(true)}
          isLoading={agentsQuery.isLoading}
        />
      </WorkspaceSidebar>
      <main style={mainStyle} aria-label="Gerenciamento de agentes">
        <h1 className="lk-sr-only">Gerenciamento de agentes</h1>
        {shouldShowLoadingState ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Refresh"
              title="Carregando agentes"
              description="A lista de agentes e suas configurações será exibida assim que o workspace responder."
              density="fill"
              role="status"
            />
          </div>
        ) : shouldShowErrorState ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="X"
              title="Não foi possível carregar agentes"
              description={agentsQuery.error?.message ?? 'Atualize a lista antes de criar, selecionar ou alterar agentes neste workspace.'}
              tone="error"
              density="fill"
              role="alert"
              actions={[{ label: 'Tentar novamente', onClick: () => void agentsQuery.refetch() }]}
            />
          </div>
        ) : activeAgent ? (
          <div style={contentStackStyle}>
            {deleteAgentMutation.isPending ? (
              <InlineStatus compact style={statusBarStyle}>
                Removendo {getAgentDisplayName(agentToDelete)} e atualizando a lista de agentes.
              </InlineStatus>
            ) : null}
            {agentsQuery.isError ? (
              <InlineStatus tone="error" compact style={statusBarStyle}>
                A lista não foi atualizada. As alterações neste agente continuam visíveis com os dados carregados anteriormente.
              </InlineStatus>
            ) : null}
            <AgentConfigView
              key={activeAgent.id}
              agent={activeAgent as AgentResponse}
              onSelectAgent={setActiveAgentId}
              onRequestDelete={(agent) => {
                setDeleteError(null);
                setAgentToDelete(agent);
              }}
              isDeleting={deleteAgentMutation.isPending}
            />
          </div>
        ) : (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Agents"
              title="Crie um agente para configurar trabalho assistido"
              description="Agentes guardam modelo, prompt, permissões de tools e histórico de execuções para tarefas recorrentes do workspace."
              density="fill"
              actions={[{ label: 'Criar agente', variant: 'primary', onClick: () => setNewAgentOpen(true) }]}
            />
          </div>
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
        message={getDeleteMessage(agentToDelete)}
        confirmLabel="Excluir agente"
        cancelLabel="Manter agente"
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
