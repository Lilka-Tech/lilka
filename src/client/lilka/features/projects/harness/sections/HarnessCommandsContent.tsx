import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { Text } from '@/client/lilka/components/ui/text';

type Command = { id: string; name: string; description: string; inputTemplate?: string | null };

/**
 * Inner content for the Commands harness section.
 * Renders command CRUD inside EditorialPanel surfaces — HarnessContentShell provides the outer page header.
 */
export function HarnessCommandsContent() {
  const navigate = useNavigate();
  const { scope } = useActiveProject();
  const utils = trpc.useUtils();
  const projectId = scope?.projectId ?? '';
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const [draft, setDraft] = useState({ name: '', description: '', inputTemplate: '' });
  const [editing, setEditing] = useState<Command | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Command | null>(null);
  const invalidate = () => utils.commandRouter.queryCommands.invalidate({ projectId });
  const create = trpc.commandRouter.createCommand.useMutation({
    onSuccess: () => {
      setDraft({ name: '', description: '', inputTemplate: '' });
      void invalidate();
    },
  });
  const update = trpc.commandRouter.updateCommand.useMutation({
    onSuccess: () => {
      setEditing(null);
      void invalidate();
    },
  });
  const remove = trpc.commandRouter.deleteCommand.useMutation({ onSuccess: () => void invalidate() });
  const commands = (commandsQuery.data ?? []) as Command[];

  const handleCreate = () => {
    if (!draft.name.trim() || !draft.description.trim() || create.isPending) return;
    create.mutate({
      name: draft.name.trim(),
      description: draft.description.trim(),
      projectId,
      inputTemplate: draft.inputTemplate.trim() || null,
    });
  };

  return (
    <div className={editorialStyles.stack}>
      <EditorialPanel
        eyebrow=".agents/commands/"
        title={uiText('projects.new.command.cd4c7d')}
        description={uiText('projects.create.a.reusable.shortcut.for.this.project.s.agents.ef2a95')}
        actions={
          <Button size="sm" variant="primary" disabled={!draft.name.trim() || !draft.description.trim() || create.isPending} onClick={handleCreate}>
            <Icon name="Plus" style={{ width: 13, height: 13 }} />{' '}
            {create.isPending ? uiText('components.creating.64356c') : uiText('projects.create.command.1538a5')}
          </Button>
        }
      >
        <form
          className={editorialStyles.grid2}
          onSubmit={(event) => {
            event.preventDefault();
            handleCreate();
          }}
        >
          <FormField
            label={uiText('account.name.13030d')}
            name="command-name"
            autoComplete="off"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            placeholder={uiText('components.e.g.review.118cdc')}
          />
          <FormField
            label={uiText('components.description.469768')}
            name="command-description"
            autoComplete="off"
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            placeholder={uiText('projects.e.g.review.the.current.changes.026407')}
          />
        </form>
      </EditorialPanel>

      {create.isError || update.isError || remove.isError ? (
        <InlineStatus tone="error" role="alert">
          {create.error?.message ??
            update.error?.message ??
            remove.error?.message ??
            uiText('projects.could.not.save.the.command.review.the.fields.and.8d7d0c')}
        </InlineStatus>
      ) : null}

      {commandsQuery.isLoading ? (
        <InlineStatus compact>{uiText('projects.loading.commands.48dbe9')}</InlineStatus>
      ) : commandsQuery.isError ? (
        <EmptyState
          icon="Terminal"
          title={uiText('projects.could.not.load.commands.fcb515')}
          description={commandsQuery.error?.message ?? uiText('projects.try.again.to.query.this.project.s.commands.db207e')}
          density="panel"
          tone="error"
          actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: () => void commandsQuery.refetch() }]}
        />
      ) : commands.length === 0 ? (
        <EmptyState
          icon="Terminal"
          title={uiText('projects.no.commands.in.this.project.cdc5f7')}
          description={uiText('projects.use.the.form.above.to.create.this.project.s.dd53bb')}
          density="panel"
        />
      ) : null}
      {!commandsQuery.isLoading && commands.length > 0 ? (
        <EditorialPanel
          eyebrow="Atalhos Registrados"
          title={uiText('harness.commands.title')}
          badge={<Chip className="lk-mono">{commands.length}</Chip>}
          flush
        >
          <div className={editorialStyles.rowList}>
            {commands.map((command) => {
              const isEditing = editing?.id === command.id;
              const current = isEditing ? editing : command;
              return (
                <div key={command.id} className={editorialStyles.rowItem} style={{ flexWrap: 'wrap' }}>
                  {isEditing ? (
                    <div className={editorialStyles.grid2} style={{ flex: '1 1 320px' }}>
                      <FormField
                        aria-label={uiText('projects.command.name.7e4141')}
                        name={`command-name-${current.id}`}
                        autoComplete="off"
                        value={current.name}
                        onChange={(event) => setEditing({ ...current, name: event.target.value })}
                      />
                      <FormField
                        aria-label={uiText('projects.command.description.87b694')}
                        name={`command-description-${current.id}`}
                        autoComplete="off"
                        value={current.description}
                        onChange={(event) => setEditing({ ...current, description: event.target.value })}
                      />
                    </div>
                  ) : (
                    <div className={editorialStyles.rowItemText} style={{ flex: '1 1 240px' }}>
                      <div className={editorialStyles.panelTitleRow}>
                        <Icon name="Terminal" style={{ width: 13, height: 13, color: 'var(--lk-fg-3)', flexShrink: 0 }} />
                        <span className={editorialStyles.rowItemTitle}>/{command.name}</span>
                      </div>
                      <Text as="span" size={12} tone="muted" leading={1.45}>{command.description}</Text>
                    </div>
                  )}
                  <div className={editorialStyles.inlineActions}>
                    {isEditing ? (
                      <>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            update.mutate({
                              id: current.id,
                              projectId,
                              name: current.name.trim(),
                              description: current.description.trim(),
                              inputTemplate: current.inputTemplate ?? null,
                            })
                          }
                          disabled={update.isPending || !current.name.trim() || !current.description.trim()}
                        >
                          {uiText('chat.save.93bf2d')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                          {uiText('components.cancel.c111e0')}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => navigate(`/projects/${projectId}/harness/workshop/commands/${command.id}/implementation`)}
                        >
                          {uiText('harness.implementation.ui.24')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(command)}>
                          <Icon name="Pencil" style={{ width: 13, height: 13 }} /> {uiText('chat.edit.2b5f23')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setPendingDelete(command)} disabled={remove.isPending}>
                          <Icon name="Trash" style={{ width: 13, height: 13 }} /> {uiText('chat.delete.8e7c13')}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </EditorialPanel>
      ) : null}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={uiText('chat.delete.8e7c13')}
        message={pendingDelete ? uiText('projects.delete.command.this.removes.the.shortcut.from.this.aa29d6', { value0: pendingDelete.name }) : ''}
        confirmLabel={uiText('chat.delete.8e7c13')}
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={() => {
          if (!pendingDelete) return;
          remove.mutate({ id: pendingDelete.id, projectId }, { onSuccess: () => setPendingDelete(null) });
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
