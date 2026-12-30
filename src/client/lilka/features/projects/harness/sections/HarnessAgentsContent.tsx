import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EditorialListItem, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { AgentEditorShell } from '@/client/lilka/features/workshop/editors/agents/AgentEditorShell';
import { WorkshopImportDialog } from '@/client/lilka/features/workshop/WorkshopImportDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { describeAgentCopy } from '@/client/lilka/utils/agentPresentation';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { HarnessMasterDetail } from '../components/HarnessMasterDetail';
import type { HarnessResourceRouteProps } from '../HarnessLayout';

const NOOP_GLOBAL_AGENTS_QUERY = () => ({
  data: undefined as
    | undefined
    | Array<{
        id: string;
        name: string;
        description?: string | null;
        type?: string;
        cognitiveKind?: 'system1' | 'system2' | null;
        scopeProjectId?: string | null;
        acpProvider?: unknown;
      }>,
});

export function HarnessAgentsContent({
  resourceId = null,
  editorSection = null,
  onSelectResource,
  onEditorSectionChange,
  toast,
}: Partial<HarnessResourceRouteProps> & { toast: HarnessResourceRouteProps['toast'] }) {
  const { scope, refetch: refetchProject } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const utils = trpc.useUtils();

  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const [localSection, setLocalSection] = useState<string>('overview');
  const [search, setSearch] = useState('');
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);

  const activeId = onSelectResource ? resourceId : localSelectedId;
  const activeSection = (onEditorSectionChange ? editorSection : localSection) ?? 'overview';

  const selectAgent = (id: string | null, section?: string) => {
    if (onSelectResource) {
      onSelectResource(id, section);
    } else {
      setLocalSelectedId(id);
      if (section) setLocalSection(section);
    }
  };

  const changeSection = (nextSection: string) => {
    if (onEditorSectionChange) {
      onEditorSectionChange(nextSection);
    } else {
      setLocalSection(nextSection);
    }
  };

  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const useGlobalAgentsQuery = trpc.agentRouter.queryAgents?.useQuery ?? NOOP_GLOBAL_AGENTS_QUERY;
  const globalAgentsQuery = useGlobalAgentsQuery(undefined, { staleTime: 30_000 });

  const deleteAgent = trpc.agentRouter.deleteAgent.useMutation({
    onSuccess: (_data, variables) => {
      setPendingDelete(null);
      void utils.agentRouter.queryAgents.invalidate();
      void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      refetchProject();
      if (activeId === variables.id) selectAgent(null);
      toast.showInfo(uiText('workshop.agent.deleted.44a628'));
    },
    onError: (err) => toast.showError(err.message),
  });

  const agents = useMemo(() => {
    const projectAgents = (agentsQuery.data ?? []).filter((agent) => agent.type !== 'system');
    const seen = new Set(projectAgents.map((agent) => agent.id));
    const directAcpAgents = (globalAgentsQuery.data ?? []).filter((agent) => agent.type === 'acp_direct' && !seen.has(agent.id));
    const all = [...projectAgents, ...directAcpAgents];
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter((agent) => agent.name.toLowerCase().includes(term) || (agent.description ?? '').toLowerCase().includes(term));
  }, [agentsQuery.data, globalAgentsQuery.data, search]);

  const listContent = agentsQuery.isLoading ? (
    <div style={{ padding: 10 }}>
      <InlineStatus icon="Refresh" compact>
        {uiText('components.loading.9e0a40')}
      </InlineStatus>
    </div>
  ) : agentsQuery.isError ? (
    <EmptyState
      icon="X"
      title={uiText('connectors.error.8dba36')}
      description={agentsQuery.error?.message || uiText('workshop.failed.to.load.agents.1d089b')}
      actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void agentsQuery.refetch() }]}
      density="fill"
      tone="error"
    />
  ) : agents.length === 0 ? (
    <EmptyState
      icon="Agents"
      title={search ? uiText('code.no.results.44deb7') : uiText('components.no.agents.437fc6')}
      description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('workshop.create.an.agent.to.get.started.c47ded')}
      density="fill"
    />
  ) : (
    <>
      {agents.map((agent) => {
        const isProtected = isNativeAgentIdentity(agent) || agent.type === 'acp_direct';
        return (
          <div key={agent.id} className={editorialStyles.listRowWithAction}>
            <EditorialListItem
              active={activeId === agent.id}
              title={agent.name}
              meta={agent.description || uiText('console.no.description.583d8a')}
              right={
                <div className={editorialStyles.inlineActions}>
                  {agent.cognitiveKind === 'system1' ? <Chip tone="info">{uiText('agents.cognitive.badge.system1')}</Chip> : null}
                  {agent.acpProvider || agent.type === 'acp_direct' ? <Chip tone="accent">{uiText('integrations.acp.name')}</Chip> : null}
                  <Chip tone={agent.scopeProjectId ? 'ok' : 'default'}>{agent.scopeProjectId ? 'Projeto' : 'Global'}</Chip>
                </div>
              }
              onClick={() => selectAgent(agent.id)}
            />
            {!isProtected ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                className={editorialStyles.listRowIconAction}
                aria-label={`${uiText('components.delete.ee4f5a')} ${agent.name}`}
                title={uiText('components.delete.ee4f5a')}
                onClick={() => setPendingDelete({ id: agent.id, name: agent.name })}
              >
                <Icon name="Trash" size="sm" />
              </Button>
            ) : null}
          </div>
        );
      })}
    </>
  );

  const detailContent = activeId ? (
    <AgentEditorShell agentId={activeId} section={activeSection} onSectionChange={changeSection} projectId={projectId} toast={toast} />
  ) : (
    <EmptyState
      icon="Agents"
      density="fill"
      title={uiText('components.agents.9930c6')}
      description={uiText('workshop.create.an.agent.to.get.started.c47ded')}
      actions={[
        { label: uiText('workshop.create.65fcd4', { value0: uiText('components.agent.354b2d') }), variant: 'primary', onClick: () => setShowNewDialog(true) },
        {
          label: uiText('workshop.import.57eba6', { value0: uiText('components.agent.354b2d').toLowerCase() }),
          variant: 'secondary',
          onClick: () => setShowImportDialog(true),
        },
      ]}
    />
  );

  return (
    <>
      <HarnessMasterDetail
        listTitle={uiText('components.agents.9930c6')}
        count={agents.length}
        headerActions={
          <>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => setShowImportDialog(true)}
              aria-label={uiText('workshop.import.57eba6', { value0: uiText('components.agent.354b2d').toLowerCase() })}
              title={uiText('workshop.import.57eba6', { value0: uiText('components.agent.354b2d').toLowerCase() })}
            >
              <Icon name="FolderImport" size="sm" />
            </Button>
            <Button variant="primary" size="sm" onClick={() => setShowNewDialog(true)}>
              <Icon name="Plus" size="sm" /> {uiText('ui.new.b73f28')}
            </Button>
          </>
        }
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={uiText('workshop.search.cedadf', { value0: uiText('components.agents.9930c6').toLowerCase() })}
        searchAriaLabel={uiText('workshop.search.8a4181', { value0: uiText('components.agents.9930c6').toLowerCase() })}
        listAriaLabel={uiText('workshop.agent.list.a50f8c')}
        listContent={listContent}
        detailContent={detailContent}
        hasSelection={Boolean(activeId)}
        selectedId={activeId}
        onClearSelection={() => selectAgent(null)}
        switcherOptions={agents.map((agent) => ({ id: agent.id, label: agent.name }))}
        onSwitchSelection={(id) => selectAgent(id)}
      />

      {showNewDialog ? (
        <NewAgentDialog
          scopeProjectId={projectId}
          onCreated={(agentId, section) => {
            void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
            refetchProject();
            selectAgent(agentId, section ?? 'overview');
            setShowNewDialog(false);
          }}
          onClose={() => setShowNewDialog(false)}
        />
      ) : null}

      {showImportDialog ? (
        <WorkshopImportDialog
          resourceType="agents"
          projectId={projectId}
          onImported={(importedId, copyReport) => {
            void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
            refetchProject();
            selectAgent(importedId, 'overview');
            toast.showSuccess(describeAgentCopy(copyReport));
          }}
          onClose={() => setShowImportDialog(false)}
        />
      ) : null}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={uiText('components.delete.ee4f5a')}
        message={
          pendingDelete ? `${uiText('components.are.you.sure.you.want.to.delete.aaa0cb')}${pendingDelete.name}${uiText('components.message.2986cc')}` : ''
        }
        confirmLabel={uiText('components.delete.ee4f5a')}
        isPending={deleteAgent.isPending}
        errorMessage={deleteAgent.error?.message ?? null}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteAgent.mutate({ id: pendingDelete.id });
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
