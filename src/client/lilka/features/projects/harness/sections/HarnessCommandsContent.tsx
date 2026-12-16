import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { EditorialListItem, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { CommandEditorShell } from '@/client/lilka/features/workshop/editors/commands/CommandEditorShell';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { HarnessMasterDetail } from '../components/HarnessMasterDetail';
import type { HarnessResourceRouteProps, HarnessToast } from '../HarnessLayout';

type CommandItem = { id: string; name: string; description?: string | null; inputTemplate?: string | null };

const NOOP_TOAST: HarnessToast = {
  showSuccess: () => undefined,
  showInfo: () => undefined,
  showError: () => undefined,
};

/**
 * Unified master-detail Commands surface inside Harness Resources.
 * Lists project commands on the left and renders the full CommandEditorShell on the right.
 */
export function HarnessCommandsContent({
  resourceId = null,
  editorSection = null,
  onSelectResource,
  onEditorSectionChange,
  toast = NOOP_TOAST,
}: Partial<HarnessResourceRouteProps> = {}) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const utils = trpc.useUtils();

  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const [localSection, setLocalSection] = useState<string>('overview');
  const [search, setSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<CommandItem | null>(null);

  const activeId = onSelectResource ? resourceId : localSelectedId;
  const activeSection = (onEditorSectionChange ? editorSection : localSection) ?? 'overview';

  const selectCommand = (id: string | null, section?: string) => {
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

  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const invalidate = () => utils.commandRouter.queryCommands.invalidate({ projectId });

  const createCommand = trpc.commandRouter.createCommand.useMutation({
    onSuccess: (command) => {
      void invalidate();
      const createdId = (command as { id?: string } | undefined)?.id;
      if (createdId) selectCommand(createdId, 'overview');
      toast.showSuccess(uiText('workshop.command.created.complete.the.configuration.c9c635'));
    },
    onError: (err) => toast.showError(err.message),
  });

  const deleteCommand = trpc.commandRouter.deleteCommand.useMutation({
    onSuccess: (_data, variables) => {
      setPendingDelete(null);
      void invalidate();
      if (activeId === variables.id) selectCommand(null);
      toast.showInfo(uiText('components.command.deleted.716ad5'));
    },
    onError: (err) => toast.showError(err.message),
  });

  const allCommands = (commandsQuery.data ?? []) as CommandItem[];
  const commands = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return allCommands;
    return allCommands.filter((cmd) => cmd.name.toLowerCase().includes(term) || (cmd.description ?? '').toLowerCase().includes(term));
  }, [allCommands, search]);

  const handleCreate = () => {
    if (!projectId || createCommand.isPending) return;
    createCommand.mutate({
      name: uiText('projects.new.command.cd4c7d'),
      description: uiText('workshop.describe.what.this.command.does.f58b2e'),
      projectId,
    });
  };

  const listContent = (
    <>
      {commandsQuery.isLoading ? (
        <div style={{ padding: 10 }}>
          <InlineStatus icon="Refresh" compact>
            {uiText('projects.loading.commands.48dbe9')}
          </InlineStatus>
        </div>
      ) : null}
      {commandsQuery.isError ? (
        <EmptyState
          icon="Terminal"
          title={uiText('projects.could.not.load.commands.fcb515')}
          description={commandsQuery.error?.message ?? uiText('projects.try.again.to.query.this.project.s.commands.db207e')}
          density="panel"
          tone="error"
          actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void commandsQuery.refetch() }]}
        />
      ) : null}
      {!commandsQuery.isLoading && !commandsQuery.isError && commands.length === 0 ? (
        <EmptyState
          icon="Terminal"
          title={search ? uiText('code.no.results.44deb7') : uiText('projects.no.commands.in.this.project.cdc5f7')}
          description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('workshop.create.a.command.to.get.started.d256fa')}
          density="fill"
        />
      ) : null}
      {commands.map((command) => (
        <div key={command.id} className={editorialStyles.listRowWithAction}>
          <EditorialListItem
            active={activeId === command.id}
            title={`/${command.name}`}
            meta={command.description || uiText('console.no.description.583d8a')}
            onClick={() => selectCommand(command.id)}
          />
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            className={editorialStyles.listRowIconAction}
            aria-label={`${uiText('chat.delete.8e7c13')} ${command.name}`}
            title={uiText('chat.delete.8e7c13')}
            onClick={() => setPendingDelete(command)}
          >
            <Icon name="Trash" size="sm" />
          </Button>
        </div>
      ))}
    </>
  );

  const detailContent = activeId ? (
    <CommandEditorShell commandId={activeId} section={activeSection} onSectionChange={changeSection} projectId={projectId} toast={toast} />
  ) : (
    <EmptyState
      icon="Terminal"
      density="fill"
      title={uiText('harness.commands.title')}
      description={uiText('workshop.create.a.command.to.get.started.d256fa')}
      actions={[{ label: uiText('projects.create.command.1538a5'), variant: 'primary', onClick: handleCreate }]}
    />
  );

  return (
    <>
      <HarnessMasterDetail
        listTitle={uiText('components.commands.0c3e00')}
        count={commands.length}
        headerActions={
          <Button variant="primary" size="sm" onClick={handleCreate} disabled={createCommand.isPending}>
            <Icon name="Plus" size="sm" /> {uiText('ui.new.b73f28')}
          </Button>
        }
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={uiText('workshop.search.cedadf', { value0: uiText('components.commands.0c3e00').toLowerCase() })}
        searchAriaLabel={uiText('workshop.search.8a4181', { value0: uiText('components.commands.0c3e00').toLowerCase() })}
        listAriaLabel={uiText('components.command.list.45a1e7')}
        listContent={listContent}
        detailContent={detailContent}
        hasSelection={Boolean(activeId)}
        selectedId={activeId}
        onClearSelection={() => selectCommand(null)}
        switcherOptions={commands.map((command) => ({ id: command.id, label: `/${command.name}` }))}
        onSwitchSelection={(id) => selectCommand(id)}
      />

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={uiText('chat.delete.8e7c13')}
        message={pendingDelete ? uiText('projects.delete.command.this.removes.the.shortcut.from.this.aa29d6', { value0: pendingDelete.name }) : ''}
        confirmLabel={uiText('chat.delete.8e7c13')}
        isPending={deleteCommand.isPending}
        errorMessage={deleteCommand.error?.message ?? null}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteCommand.mutate({ id: pendingDelete.id, projectId });
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
