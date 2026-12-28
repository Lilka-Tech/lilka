import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EditorialListItem, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AgencyEditorShell } from '@/client/lilka/features/workshop/editors/agencies/AgencyEditorShell';
import { WorkshopImportDialog } from '@/client/lilka/features/workshop/WorkshopImportDialog';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { HarnessMasterDetail } from '../components/HarnessMasterDetail';
import type { HarnessResourceRouteProps } from '../HarnessLayout';

export function HarnessAgenciesContent({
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
  const [localSection, setLocalSection] = useState<string>('flow');
  const [search, setSearch] = useState('');
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);

  const activeId = onSelectResource ? resourceId : localSelectedId;
  const activeSection = (onEditorSectionChange ? editorSection : localSection) ?? 'flow';

  const selectAgency = (id: string | null, section?: string) => {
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

  const agenciesQuery = trpc.lineRouter.queryLinesByProject.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });

  const createAgency = trpc.lineRouter.createLine.useMutation({
    onSuccess: (agency) => {
      void utils.lineRouter.queryLines.invalidate();
      void utils.lineRouter.queryLinesByProject.invalidate({ projectId });
      void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      refetchProject();
      selectAgency(agency.id, 'flow');
      toast.showSuccess(uiText('workshop.agency.created.complete.the.workflow.ab9d48'));
    },
    onError: (err) => toast.showError(err.message),
  });

  const deleteAgency = trpc.lineRouter.deleteLine.useMutation({
    onSuccess: (_data, variables) => {
      setPendingDelete(null);
      void utils.lineRouter.queryLines.invalidate();
      void utils.lineRouter.queryLinesByIds.invalidate();
      void utils.lineRouter.queryLinesByProject.invalidate({ projectId });
      void utils.projectRouter.queryProjectById.invalidate({ id: projectId });
      refetchProject();
      if (activeId === variables.id) selectAgency(null);
      toast.showInfo(uiText('workshop.agency.deleted.6ac835'));
    },
    onError: (err) => toast.showError(err.message),
  });

  const handleCreate = () => {
    if (!projectId || createAgency.isPending) return;
    createAgency.mutate({
      name: uiText('agencies.new.agency.e28757'),
      description: uiText('components.describe.this.workflow.s.purpose.9b2197'),
      projectId,
    });
  };

  const agencies = useMemo(() => {
    const all = agenciesQuery.data ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter((agency) => agency.name.toLowerCase().includes(term) || (agency.description ?? '').toLowerCase().includes(term));
  }, [agenciesQuery.data, search]);

  const listContent = agenciesQuery.isLoading ? (
    <div style={{ padding: 10 }}>
      <InlineStatus icon="Refresh" compact>
        {uiText('components.loading.9e0a40')}
      </InlineStatus>
    </div>
  ) : agenciesQuery.isError ? (
    <EmptyState
      icon="X"
      title={uiText('connectors.error.8dba36')}
      description={agenciesQuery.error?.message || uiText('workshop.failed.to.load.agencies.adc912')}
      actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void agenciesQuery.refetch() }]}
      density="fill"
      tone="error"
    />
  ) : agencies.length === 0 ? (
    <EmptyState
      icon="Agency"
      title={search ? uiText('code.no.results.44deb7') : uiText('components.no.agencies.0cc9ab')}
      description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('workshop.create.an.agency.to.get.started.01ec5e')}
      density="fill"
    />
  ) : (
    agencies.map((agency) => {
      const scopedProjectId = (agency as { projectId?: string | null }).projectId;
      return (
        <div key={agency.id} className={editorialStyles.listRowWithAction}>
          <EditorialListItem
            active={activeId === agency.id}
            title={agency.name}
            meta={agency.description || uiText('console.no.description.583d8a')}
            right={<Chip tone={scopedProjectId ? 'ok' : 'default'}>{scopedProjectId ? 'Projeto' : 'Global'}</Chip>}
            onClick={() => selectAgency(agency.id)}
          />
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            className={editorialStyles.listRowIconAction}
            aria-label={`${uiText('components.delete.ee4f5a')} ${agency.name}`}
            title={uiText('components.delete.ee4f5a')}
            onClick={() => setPendingDelete({ id: agency.id, name: agency.name })}
          >
            <Icon name="Trash" size="sm" />
          </Button>
        </div>
      );
    })
  );

  const detailContent = activeId ? (
    <AgencyEditorShell agencyId={activeId} section={activeSection} onSectionChange={changeSection} projectId={projectId} toast={toast} />
  ) : (
    <EmptyState
      icon="Agency"
      density="fill"
      title={uiText('components.agencies.24a882')}
      description={uiText('workshop.create.an.agency.to.get.started.01ec5e')}
      actions={[
        { label: uiText('workshop.create.65fcd4', { value0: uiText('components.agency.0a20ba') }), variant: 'primary', onClick: handleCreate },
        {
          label: uiText('workshop.import.57eba6', { value0: uiText('components.agency.0a20ba').toLowerCase() }),
          variant: 'secondary',
          onClick: () => setShowImportDialog(true),
        },
      ]}
    />
  );

  if (activeId) {
    return (
      <div
        style={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        data-harness-line-editor
      >
        <AgencyEditorShell agencyId={activeId} section={activeSection} onSectionChange={changeSection} projectId={projectId} toast={toast} />
      </div>
    );
  }

  return (
    <>
      <HarnessMasterDetail
        listTitle={uiText('components.agencies.24a882')}
        count={agencies.length}
        headerActions={
          <>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => setShowImportDialog(true)}
              aria-label={uiText('workshop.import.57eba6', { value0: uiText('components.agency.0a20ba').toLowerCase() })}
              title={uiText('workshop.import.57eba6', { value0: uiText('components.agency.0a20ba').toLowerCase() })}
            >
              <Icon name="FolderImport" size="sm" />
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreate} disabled={createAgency.isPending}>
              <Icon name="Plus" size="sm" /> {uiText('ui.new.b73f28')}
            </Button>
          </>
        }
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={uiText('workshop.search.cedadf', { value0: uiText('components.agencies.24a882').toLowerCase() })}
        searchAriaLabel={uiText('workshop.search.8a4181', { value0: uiText('components.agencies.24a882').toLowerCase() })}
        listAriaLabel={uiText('workshop.agency.list.6321aa')}
        listContent={listContent}
        detailContent={detailContent}
        hasSelection={false}
      />

      {showImportDialog ? (
        <WorkshopImportDialog
          resourceType="agencies"
          projectId={projectId}
          onImported={(importedId) => {
            void utils.lineRouter.queryLinesByProject.invalidate({ projectId });
            refetchProject();
            selectAgency(importedId, 'flow');
            toast.showSuccess(uiText('workshop.agency.imported.successfully.b31df3'));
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
        isPending={deleteAgency.isPending}
        errorMessage={deleteAgency.error?.message ?? null}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteAgency.mutate({ id: pendingDelete.id });
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
