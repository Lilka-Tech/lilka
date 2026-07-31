import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgenciesSidebar } from '@/client/lilka/features/chat/components/AgenciesSidebar';
import { AgentsSidebar } from '@/client/lilka/features/chat/components/AgentsSidebar';
import { consoleBodyStyle, consoleMainStyle, consoleViewRootStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { AgentConfigView } from '@/client/lilka/features/console/views/AgentsView/AgentConfigView';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { NewAgencyDialog } from '@/client/lilka/features/console/views/NewAgencyDialog';
import { AgencyWorkshopView } from '@/client/lilka/features/workshop/AgencyWorkshopView';
import { WorkshopCommandsPanel } from '@/client/lilka/features/workshop/WorkshopCommandsPanel';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type WorkshopTab = 'agents' | 'agencies' | 'commands';

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};

const statusBarStyle: CSSProperties = {
  margin: '10px 16px 0',
  flexShrink: 0,
};

function getTabFromPath(pathname: string): WorkshopTab {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] === 'agencies') return 'agencies';
  if (segments[1] === 'commands') return 'commands';
  return 'agents';
}

function getAgentDisplayName(agent: AgentResponse | null): string {
  const name = typeof agent?.name === 'string' ? agent.name.trim() : '';
  return name || 'este agente';
}

function getDeleteMessage(agent: AgentResponse | null): string {
  const name = getAgentDisplayName(agent);
  return `Excluir "${name}"? Esta ação não pode ser desfeita.`;
}

export function WorkshopPage() {
  const location = useLocation();
  const { toast, showSuccess, showInfo, hideToast } = useToast();
  const [activeTab, setActiveTab] = useState<WorkshopTab>(() => getTabFromPath(location.pathname));

  useEffect(() => {
    const tabFromPath = getTabFromPath(location.pathname);
    if (tabFromPath !== activeTab) setActiveTab(tabFromPath);
  }, [location.pathname, activeTab]);

  return (
    <div style={consoleViewRootStyle}>
      {activeTab === 'agents' ? (
        <AgentsPanel toast={{ showSuccess, showInfo }} />
      ) : activeTab === 'agencies' ? (
        <AgenciesPanel toast={{ showSuccess }} />
      ) : (
        <WorkshopCommandsPanel showSuccess={showSuccess} />
      )}
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

function AgentsPanel({ toast }: { toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void } }) {
  const { workshopSidebarHidden } = useWorkspaceChrome();
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data]);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [agentToDelete, setAgentToDelete] = useState<AgentResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteAgentMutation = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: () => {
      setDeleteError(null);
      toast.showInfo('Agente removido');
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

  return (
    <>
      <div style={consoleBodyStyle}>
        {!workshopSidebarHidden ? (
          <WorkspaceSidebar
            title={`Agentes · ${agents.length}`}
            icon="Agents"
            ariaLabel="Lista de agentes"
            minWidth={240}
            maxWidth={400}
            hideCollapseToggle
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
        ) : null}

        <main style={consoleMainStyle} aria-label="Configuração do agente">
          {agentsQuery.isLoading && !hasAgents ? (
            <div style={emptyStyle}>
              <EmptyState
                icon="Refresh"
                title="Carregando agentes"
                description="A lista será exibida assim que o workspace responder."
                density="fill"
                role="status"
              />
            </div>
          ) : agentsQuery.isError && !hasAgents ? (
            <div style={emptyStyle}>
              <EmptyState
                icon="X"
                title="Erro ao carregar agentes"
                description={agentsQuery.error?.message ?? 'Tente novamente.'}
                tone="error"
                density="fill"
                role="alert"
                actions={[{ label: 'Tentar novamente', onClick: () => void agentsQuery.refetch() }]}
              />
            </div>
          ) : activeAgent ? (
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              {deleteAgentMutation.isPending && (
                <InlineStatus compact style={statusBarStyle}>
                  Removendo {getAgentDisplayName(agentToDelete)} …
                </InlineStatus>
              )}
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
            <div style={emptyStyle}>
              <EmptyState
                icon="Agents"
                title="Crie um agente"
                description="Agentes guardam prompt, modelo ou ACP, permissões e histórico de execuções."
                density="fill"
                actions={[{ label: 'Criar agente', variant: 'primary', onClick: () => setNewAgentOpen(true) }]}
              />
            </div>
          )}
        </main>
      </div>

      {newAgentOpen && (
        <NewAgentDialog
          onClose={() => setNewAgentOpen(false)}
          onCreated={(agentId) => {
            setActiveAgentId(agentId);
            setNewAgentOpen(false);
            toast.showSuccess('Agente criado');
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
    </>
  );
}

function AgenciesPanel({ toast }: { toast: { showSuccess: (msg: string) => void } }) {
  const { workshopSidebarHidden } = useWorkspaceChrome();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const agencies = useMemo(() => agenciesQuery.data ?? [], [agenciesQuery.data]);
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);

  useEffect(() => {
    if (agencies.length === 0) {
      if (activeAgencyId) setActiveAgencyId(null);
      return;
    }
    if (!activeAgencyId) setActiveAgencyId(agencies[0]?.id ?? null);
  }, [activeAgencyId, agencies]);

  return (
    <>
      <div style={consoleBodyStyle}>
        {!workshopSidebarHidden ? (
          <WorkspaceSidebar
            title={`Agências · ${agencies.length}`}
            icon="Agency"
            ariaLabel="Lista de agências"
            minWidth={240}
            maxWidth={400}
            hideCollapseToggle
            headerAccessory={
              <Button variant="ghost" size="sm" iconOnly onClick={() => setNewAgencyOpen(true)} aria-label="Nova agência" style={{ height: 28, width: 28 }}>
                <Icon name="Plus" size="sm" />
              </Button>
            }
          >
            <AgenciesSidebar
              agencies={agencies}
              activeAgencyId={activeAgencyId}
              onSelectAgency={setActiveAgencyId}
              onNewAgency={() => setNewAgencyOpen(true)}
              isLoading={agenciesQuery.isLoading}
            />
          </WorkspaceSidebar>
        ) : null}

        <main style={consoleMainStyle} aria-label="Configuração da agência">
          {activeAgencyId ? (
            <AgencyWorkshopView agencyId={activeAgencyId} onAgencyDeleted={() => setActiveAgencyId(null)} />
          ) : (
            <div style={emptyStyle}>
              {agenciesQuery.isLoading ? (
                <EmptyState icon="Refresh" title="Carregando agências" description="Preparando a lista de agências." density="fill" role="status" />
              ) : (
                <EmptyState
                  icon="Agency"
                  title="Crie uma agência"
                  description="Agências definem etapas, responsáveis e contratos de saída. Execuções acontecem nos projetos vinculados."
                  density="fill"
                  role="status"
                  actions={[{ label: 'Criar agência', variant: 'primary', onClick: () => setNewAgencyOpen(true) }]}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {newAgencyOpen && (
        <NewAgencyDialog
          onClose={() => setNewAgencyOpen(false)}
          onCreated={(agencyId) => {
            setActiveAgencyId(agencyId);
            setNewAgencyOpen(false);
            toast.showSuccess('Agência criada');
          }}
        />
      )}
    </>
  );
}
