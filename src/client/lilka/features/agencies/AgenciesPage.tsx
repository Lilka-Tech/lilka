// @ts-nocheck
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { NewAgencyDialog } from '@/client/lilka/features/console/views/NewAgencyDialog';
import { AgenciesSidebar } from '@/client/lilka/features/chat/components/AgenciesSidebar';
import { AgencyKanbanPane } from '@/client/lilka/features/chat/components/AgencyKanbanPane';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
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
    if (!activeAgencyId || !agencies.some((agency) => agency.id === activeAgencyId)) {
      setActiveAgencyId(agencies[0]?.id ?? null);
    }
  }, [activeAgencyId, agencies, location.search]);

  return (
    <div style={rootStyle}>
      <WorkspaceSidebar title="Agencies" icon="Agency" ariaLabel="Navegação Agencies">
        <AgenciesSidebar
          agencies={agencies}
          activeAgencyId={activeAgencyId}
          onSelectAgency={setActiveAgencyId}
          onNewAgency={() => setNewAgencyOpen(true)}
          isLoading={agenciesQuery.isLoading}
        />
      </WorkspaceSidebar>
      <main style={mainStyle} aria-label="Gerenciamento de agências">
        {activeAgencyId ? (
          <AgencyKanbanPane
            agencyId={activeAgencyId}
            isSidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
            onAgencyDeleted={() => setActiveAgencyId(null)}
          />
        ) : (
          <div style={emptyStyle}>{agenciesQuery.isLoading ? 'Carregando agências.' : 'Nenhuma agência criada ainda.'}</div>
        )}
      </main>

      <ToastRenderer toast={toast} hideToast={hideToast} />
      {newAgencyOpen && (
        <NewAgencyDialog
          onClose={() => setNewAgencyOpen(false)}
          onCreated={(agencyId) => {
            setActiveAgencyId(agencyId);
            setNewAgencyOpen(false);
            showSuccess('Agência criada');
          }}
        />
      )}
    </div>
  );
}
