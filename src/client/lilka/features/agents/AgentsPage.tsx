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
import { t as uiText } from '@/client/lilka/i18n';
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
  return name || uiText('agents.this.agent.ed6158');
}

function getDeleteMessage(agent: AgentResponse | null): string {
  const name = getAgentDisplayName(agent);
  return uiText('agents.delete.this.action.cannot.be.undone.63fc21', { value0: name });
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
      showInfo(uiText('agents.agent.removed.22de66'));
      const remaining = agents.filter((agent) => agent.id !== agentToDelete?.id);
      setActiveAgentId(remaining[0]?.id ?? null);
      setAgentToDelete(null);
      void utils.agentRouter.queryAgents.invalidate();
    },
    onError: (err) => setDeleteError(err.message || uiText('agents.could.not.delete.the.agent.f0f85a')),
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
        ariaLabel={uiText('agents.agents.navigation.d12337')}
        headerAccessory={
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => setNewAgentOpen(true)}
            aria-label={uiText('agents.new.agent.768362')}
            style={{ height: 28, width: 28 }}
          >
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
      <main style={mainStyle} aria-label={uiText('agents.agent.management.acf9a6')}>
        <h1 className="lk-sr-only">{uiText('agents.agent.management.acf9a6')}</h1>
        {shouldShowLoadingState ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Refresh"
              title={uiText('agents.loading.agents.6f0dd7')}
              description={uiText('agents.the.agents.and.their.settings.will.appear.when.the.595ef4')}
              density="fill"
              role="status"
            />
          </div>
        ) : shouldShowErrorState ? (
          <div style={stateShellStyle}>
            <EmptyState
              icon="X"
              title={uiText('agents.could.not.load.agents.ba029a')}
              description={agentsQuery.error?.message ?? uiText('agents.refresh.the.list.before.creating.selecting.or.changing.agents.560706')}
              tone="error"
              density="fill"
              role="alert"
              actions={[{ label: uiText('components.try.again.04fc24'), onClick: () => void agentsQuery.refetch() }]}
            />
          </div>
        ) : activeAgent ? (
          <div style={contentStackStyle}>
            {deleteAgentMutation.isPending ? (
              <InlineStatus compact style={statusBarStyle}>
                {uiText('components.removing.c3aeda')} {getAgentDisplayName(agentToDelete)} {uiText('agents.and.refreshing.the.agent.list.5f8218')}
              </InlineStatus>
            ) : null}
            {agentsQuery.isError ? (
              <InlineStatus tone="error" compact style={statusBarStyle}>
                {uiText('agents.the.list.was.not.refreshed.this.agent.s.changes.c10783')}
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
              title={uiText('agents.create.an.agent.to.configure.assisted.work.0a081a')}
              description={uiText('agents.agents.store.a.model.prompt.tool.permissions.and.execution.67c390')}
              density="fill"
              actions={[{ label: uiText('agents.create.agent.ba3b25'), variant: 'primary', onClick: () => setNewAgentOpen(true) }]}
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
            showSuccess(uiText('agents.agent.created.1fabf1'));
          }}
        />
      )}
      <ConfirmDialog
        isOpen={Boolean(agentToDelete)}
        title={uiText('agents.delete.agent.f0f37d')}
        message={getDeleteMessage(agentToDelete)}
        confirmLabel={uiText('agents.delete.agent.f0f37d')}
        cancelLabel={uiText('agents.keep.agent.f1df62')}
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
