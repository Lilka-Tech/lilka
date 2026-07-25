import type { CSSProperties } from 'react';
import { useCallback, useState } from 'react';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AgencyConfigPanel } from '@/client/lilka/features/chat/components/AgencyConfigDrawer';
import { EditorTab } from '@/client/lilka/features/console/views/AgenciesView/EditorTab';
import { VersionsTab } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

type TabId = 'workflow' | 'config' | 'versions';

const TABS: TopBarTabDef[] = [
  { id: 'workflow', label: 'Workflow', icon: 'Split' },
  { id: 'config', label: 'Configuração', icon: 'Settings' },
  { id: 'versions', label: 'Versões', icon: 'Clock' },
];

const panelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg-2)',
};

export interface AgencyWorkshopViewProps {
  agencyId: string;
  onAgencyDeleted?: () => void;
}

export function AgencyWorkshopView({ agencyId, onAgencyDeleted }: AgencyWorkshopViewProps) {
  const utils = trpc.useUtils();
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { staleTime: 15_000 });
  const agency = (agencyQuery.data ?? null) as AgencyResponse | null;

  const [tab, setTab] = useState<TabId>('workflow');
  const [pendingDelete, setPendingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deleteAgencyMutation = trpc.agencyRouter.deleteAgency.useMutation({
    onSuccess: () => {
      void utils.agencyRouter.queryAgencies.invalidate();
      setPendingDelete(false);
      setDeleteError(null);
      onAgencyDeleted?.();
    },
    onError: (err) => {
      setDeleteError(err.message || 'Falha ao excluir agência.');
    },
  });

  const handleDeleteRequest = useCallback(() => {
    setDeleteError(null);
    setPendingDelete(true);
  }, []);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
      <TopBar ariaLabel="Configuração da agência" tabs={TABS} activeTab={tab} onTabChange={(id) => setTab(id as TabId)} />

      {agencyQuery.isError && (
        <InlineStatus tone="error" compact style={{ margin: '10px 22px 0' }}>
          {agencyQuery.error.message ?? 'Não foi possível carregar a agência.'}
        </InlineStatus>
      )}

      <div style={panelStyle} role="tabpanel">
        {tab === 'workflow' && <EditorTab agencyId={agencyId} />}
        {tab === 'config' && (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <AgencyConfigPanel agencyId={agencyId} variant="embedded" onRequestDelete={handleDeleteRequest} />
          </div>
        )}
        {tab === 'versions' && <VersionsTab agencyId={agencyId} />}
      </div>

      <ConfirmDialog
        isOpen={pendingDelete}
        title="Excluir agência"
        message={`Excluir "${agency?.name ?? 'esta agência'}"? Esta ação não pode ser desfeita.`}
        confirmLabel="Excluir agência"
        cancelLabel="Manter agência"
        variant="danger"
        isPending={deleteAgencyMutation.isPending}
        errorMessage={deleteError}
        onConfirm={() => deleteAgencyMutation.mutate({ id: agencyId })}
        onCancel={() => {
          setPendingDelete(false);
          setDeleteError(null);
        }}
      />
    </div>
  );
}
