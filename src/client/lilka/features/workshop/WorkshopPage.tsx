import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgenciesSidebar } from '@/client/lilka/features/chat/components/AgenciesSidebar';
import { AgencyKanbanPane } from '@/client/lilka/features/chat/components/AgencyKanbanPane';
import { AgentsSidebar } from '@/client/lilka/features/chat/components/AgentsSidebar';
import { AgentConfigView } from '@/client/lilka/features/console/views/AgentsView/AgentConfigView';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { NewAgencyDialog } from '@/client/lilka/features/console/views/NewAgencyDialog';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

// ─── Types ───────────────────────────────────────────────────────────────────

type WorkshopTab = 'agents' | 'agencies';

interface TabDef {
  id: WorkshopTab;
  label: string;
  icon: IconName;
}

const TABS: readonly TabDef[] = [
  { id: 'agents', label: 'Agentes', icon: 'Agents' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
];

// ─── Styles ──────────────────────────────────────────────────────────────────

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '12px 20px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  flexWrap: 'wrap',
  minWidth: 0,
};

const titleAreaStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const titleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};

const subtitleStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const tabsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  marginLeft: 'auto',
};

const tabStyle: CSSProperties = {
  height: 32,
  padding: '0 14px',
  borderRadius: 6,
  border: '1px solid transparent',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  transition: 'background 100ms, color 100ms, border-color 100ms',
};

const activeTabStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
};

const sidebarStyle: CSSProperties = {
  width: 260,
  minWidth: 200,
  maxWidth: 360,
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const sidebarHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
};

const sidebarTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
};

const sidebarBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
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
  padding: 24,
};

const statusBarStyle: CSSProperties = {
  margin: '10px 14px 0',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getTabFromPath(pathname: string): WorkshopTab {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] === 'agencies') return 'agencies';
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

// ─── Workshop Page ───────────────────────────────────────────────────────────

export function WorkshopPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast, showSuccess, showInfo, hideToast } = useToast();
  const [activeTab, setActiveTab] = useState<WorkshopTab>(() => getTabFromPath(location.pathname));

  const handleTabChange = useCallback(
    (tab: WorkshopTab) => {
      setActiveTab(tab);
      navigate(`/workshop/${tab}`, { replace: true });
    },
    [navigate],
  );

  // Sync tab from URL on location changes
  useEffect(() => {
    const tabFromPath = getTabFromPath(location.pathname);
    if (tabFromPath !== activeTab) setActiveTab(tabFromPath);
  }, [location.pathname, activeTab]);

  return (
    <div style={rootStyle}>
      {/* Header with title + tabs */}
      <header style={headerStyle}>
        <div style={titleAreaStyle}>
          <Icon name="Tool" size="md" style={{ color: 'var(--lk-accent)' }} />
          <div>
            <div style={titleStyle}>Workshop</div>
            <div style={subtitleStyle}>Oficina de IA — configure agentes e agências</div>
          </div>
        </div>
        <nav style={tabsStyle} aria-label="Seções do Workshop">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              style={{ ...tabStyle, ...(activeTab === tab.id ? activeTabStyle : {}) }}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              <Icon name={tab.icon} size="sm" />
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Body — inline content per tab */}
      {activeTab === 'agents' ? <AgentsPanel toast={{ showSuccess, showInfo }} /> : <AgenciesPanel toast={{ showSuccess }} />}

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}

// ─── Agents Panel ────────────────────────────────────────────────────────────

function AgentsPanel({ toast }: { toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void } }) {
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
      <div style={bodyStyle}>
        {/* Sidebar list */}
        <aside style={sidebarStyle} aria-label="Lista de agentes">
          <div style={sidebarHeaderStyle}>
            <span style={sidebarTitleStyle}>Agentes ({agents.length})</span>
            <Button variant="ghost" size="sm" iconOnly onClick={() => setNewAgentOpen(true)} aria-label="Novo agente" style={{ height: 26, width: 26 }}>
              <Icon name="Plus" size="sm" />
            </Button>
          </div>
          <div style={sidebarBodyStyle}>
            <AgentsSidebar
              agents={agents}
              activeAgentId={activeAgentId}
              onSelectAgent={setActiveAgentId}
              onNewAgent={() => setNewAgentOpen(true)}
              isLoading={agentsQuery.isLoading}
            />
          </div>
        </aside>

        {/* Detail / editing */}
        <main style={mainStyle} aria-label="Configuração do agente">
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
                description="Agentes guardam modelo, prompt, permissões de tools e histórico de execuções."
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

// ─── Agencies Panel ──────────────────────────────────────────────────────────

function AgenciesPanel({ toast }: { toast: { showSuccess: (msg: string) => void } }) {
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const agencies = useMemo(() => agenciesQuery.data ?? [], [agenciesQuery.data]);
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);

  useEffect(() => {
    if (agencies.length === 0) {
      if (activeAgencyId) setActiveAgencyId(null);
      return;
    }
    // Keep the id returned by NewAgencyDialog selected while its invalidated
    // query is still refetching. Otherwise the stale list immediately resets
    // the central panel to its first workflow after a successful creation.
    if (!activeAgencyId) setActiveAgencyId(agencies[0]?.id ?? null);
  }, [activeAgencyId, agencies]);

  return (
    <>
      <div style={bodyStyle}>
        {/* Sidebar list */}
        <aside style={sidebarStyle} aria-label="Lista de agências">
          <div style={sidebarHeaderStyle}>
            <span style={sidebarTitleStyle}>Agências ({agencies.length})</span>
            <Button variant="ghost" size="sm" iconOnly onClick={() => setNewAgencyOpen(true)} aria-label="Nova agência" style={{ height: 26, width: 26 }}>
              <Icon name="Plus" size="sm" />
            </Button>
          </div>
          <div style={sidebarBodyStyle}>
            <AgenciesSidebar
              agencies={agencies}
              activeAgencyId={activeAgencyId}
              onSelectAgency={setActiveAgencyId}
              onNewAgency={() => setNewAgencyOpen(true)}
              isLoading={agenciesQuery.isLoading}
            />
          </div>
        </aside>

        {/* Detail / kanban */}
        <main style={mainStyle} aria-label="Configuração da agência">
          {activeAgencyId ? (
            <AgencyKanbanPane
              agencyId={activeAgencyId}
              isSidebarCollapsed={sidebarCollapsed}
              onExpandSidebar={() => setSidebarCollapsed(false)}
              onAgencyDeleted={() => setActiveAgencyId(null)}
            />
          ) : (
            <div style={emptyStyle}>
              {agenciesQuery.isLoading ? (
                <EmptyState icon="Refresh" title="Carregando agências" description="Preparando a lista de agências." density="fill" role="status" />
              ) : (
                <EmptyState
                  icon="Agency"
                  title="Crie uma agência"
                  description="Agências organizam etapas executáveis, responsáveis e histórico de execuções."
                  density="fill"
                  role="status"
                >
                  <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setNewAgencyOpen(true)}>
                    Criar agência
                  </Button>
                </EmptyState>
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
