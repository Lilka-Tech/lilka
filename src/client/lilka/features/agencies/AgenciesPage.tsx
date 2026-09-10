import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgenciesSidebar } from '@/client/lilka/features/chat/components/AgenciesSidebar';
import { AgencyKanbanPane } from '@/client/lilka/features/chat/components/AgencyKanbanPane';
import { NewAgencyDialog } from '@/client/lilka/features/console/views/NewAgencyDialog';
import { t as uiText } from '@/client/lilka/i18n';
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
  padding: 24,
};

/**
 * @deprecated Global agency kanban lives in the project workspace (`/projects/:id/agencies`).
 * Workshop (`/projects/:id/harness/workshop/agencies/:agencyId/overview`) is the surface for designing agency workflows.
 * This page remains for legacy routes only and may be removed in a future release.
 */
export function AgenciesPage() {
  const location = useLocation();
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspaceChrome();
  const { toast, showSuccess, hideToast } = useToast();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });
  const agencies = useMemo(() => agenciesQuery.data ?? [], [agenciesQuery.data]);
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);

  useEffect(() => {
    const requestedAgencyId = new URLSearchParams(location.search).get('agency');
    if (requestedAgencyId && agencies.some((agency) => agency.id === requestedAgencyId)) {
      if (activeAgencyId !== requestedAgencyId) setActiveAgencyId(requestedAgencyId);
      return;
    }
    if (agencies.length === 0) {
      if (activeAgencyId) setActiveAgencyId(null);
      return;
    }
    // Keep the id returned by NewAgencyDialog selected while its invalidated
    // query is still refetching. Otherwise the stale list immediately resets
    // the central panel to its first workflow after a successful creation.
    if (!activeAgencyId) setActiveAgencyId(agencies[0]?.id ?? null);
  }, [activeAgencyId, agencies, location.search]);

  return (
    <div style={rootStyle}>
      <WorkspaceSidebar
        title="Agencies"
        icon="Agency"
        ariaLabel={uiText('agencies.agencies.navigation.36ffb7')}
        headerAccessory={
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => setNewAgencyOpen(true)}
            aria-label={uiText('agencies.new.agency.e28757')}
            style={{ height: 28, width: 28 }}
          >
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
      <main style={mainStyle} aria-label={uiText('agencies.agency.management.8b8cca')}>
        <h1 className="lk-sr-only">{uiText('agencies.agency.management.8b8cca')}</h1>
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
              <EmptyState
                icon="Refresh"
                title={uiText('agencies.loading.agencies.e52f9b')}
                description={uiText('agencies.preparing.the.agency.list.so.you.can.select.the.c2e483')}
                density="fill"
                role="status"
              />
            ) : (
              <EmptyState
                icon="Agency"
                title={uiText('agencies.create.an.agency.to.orchestrate.agents.58902d')}
                description={uiText('agencies.agencies.organize.executable.steps.assignees.and.execution.history.in.117d99')}
                density="fill"
                role="status"
              >
                <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setNewAgencyOpen(true)}>
                  {uiText('agencies.create.agency.d8e173')}
                </Button>
              </EmptyState>
            )}
          </div>
        )}
      </main>

      <ToastRenderer toast={toast} hideToast={hideToast} />
      {newAgencyOpen && (
        <NewAgencyDialog
          onClose={() => setNewAgencyOpen(false)}
          onCreated={(agencyId) => {
            setActiveAgencyId(agencyId);
            setNewAgencyOpen(false);
            showSuccess(uiText('agencies.agency.created.5e8f9b'));
          }}
        />
      )}
    </div>
  );
}
