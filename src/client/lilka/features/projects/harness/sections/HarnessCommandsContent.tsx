import { useNavigate } from 'react-router-dom';
import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import styles from '../HarnessEditorial.module.css';

type Command = { id: string; name: string; description: string; inputTemplate?: string | null };

const fieldStyle: CSSProperties = {
  height: 30,
  minWidth: 0,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontSize: 12.5,
};

/**
 * Inner content for the Commands harness section.
 * Renders command CRUD directly — HarnessContentShell provides the outer card/header.
 */
export function HarnessCommandsContent() {
  const navigate = useNavigate();
  const { scope } = useActiveProject();
  const utils = trpc.useUtils();
  const projectId = scope?.projectId ?? '';
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const [draft, setDraft] = useState({ name: '', description: '', inputTemplate: '' });
  const [editing, setEditing] = useState<Command | null>(null);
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

  return (
    <>
      <section style={{ padding: 14, border: '1px solid var(--lk-border)', borderRadius: 'var(--lk-r-md)', background: 'var(--lk-panel)' }}>
        <div style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, color: 'var(--lk-fg)', fontSize: 13, fontWeight: 650 }}>{uiText('projects.new.command.cd4c7d')}</h2>
          <p style={{ margin: '3px 0 0', color: 'var(--lk-fg-3)', fontSize: 11.5 }}>
            {uiText('projects.create.a.reusable.shortcut.for.this.project.s.agents.ef2a95')}
          </p>
        </div>
        <div className={styles.commandForm}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)' }}>{uiText('account.name.13030d')}</span>
            <input
              name="command-name"
              autoComplete="off"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder={uiText('components.e.g.review.118cdc')}
              style={fieldStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)' }}>{uiText('components.description.469768')}</span>
            <input
              value={draft.description}
              name="command-description"
              autoComplete="off"
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              placeholder={uiText('projects.e.g.review.the.current.changes.026407')}
              style={fieldStyle}
            />
          </label>
          <Button
            size="sm"
            disabled={!draft.name.trim() || !draft.description.trim() || create.isPending}
            onClick={() =>
              create.mutate({
                name: draft.name.trim(),
                description: draft.description.trim(),
                projectId,
                inputTemplate: draft.inputTemplate.trim() || null,
              })
            }
          >
            {create.isPending ? uiText('components.creating.64356c') : uiText('projects.create.command.1538a5')}
          </Button>
        </div>
      </section>
      {create.isError || update.isError || remove.isError ? (
        <InlineStatus tone="error" role="alert">
          {create.error?.message ??
            update.error?.message ??
            remove.error?.message ??
            uiText('projects.could.not.save.the.command.review.the.fields.and.8d7d0c')}
        </InlineStatus>
      ) : null}
      {commandsQuery.isLoading ? <InlineStatus compact>{uiText('projects.loading.commands.48dbe9')}</InlineStatus> : null}
      {commandsQuery.isError ? (
        <EmptyState
          icon="Terminal"
          title={uiText('projects.could.not.load.commands.fcb515')}
          description={commandsQuery.error?.message ?? uiText('projects.try.again.to.query.this.project.s.commands.db207e')}
          density="inline"
          tone="error"
          actions={[{ label: uiText('components.try.again.04fc24'), onClick: () => void commandsQuery.refetch() }]}
        />
      ) : null}
      {!commandsQuery.isLoading && !commandsQuery.isError && commands.length === 0 ? (
        <EmptyState
          icon="Terminal"
          title={uiText('projects.no.commands.in.this.project.cdc5f7')}
          description={uiText('projects.use.the.form.above.to.create.this.project.s.dd53bb')}
          density="inline"
        />
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {commands.map((command) => {
          const isEditing = editing?.id === command.id;
          const current = isEditing ? editing : command;
          return (
            <div
              key={command.id}
              className={styles.entityRow}
              style={{
                border: '1px solid var(--harness-row-border, var(--lk-border))',
                borderRadius: 8,
                padding: '14px 16px',
                background: 'var(--lk-panel)',
                display: 'grid',
                gap: 8,
              }}
            >
              {isEditing ? (
                <div className={styles.commandForm}>
                  <input
                    aria-label={uiText('projects.command.name.7e4141')}
                    name={`command-name-${current.id}`}
                    autoComplete="off"
                    value={current.name}
                    onChange={(event) => setEditing({ ...current, name: event.target.value })}
                    style={fieldStyle}
                  />
                  <input
                    aria-label={uiText('projects.command.description.87b694')}
                    name={`command-description-${current.id}`}
                    autoComplete="off"
                    value={current.description}
                    onChange={(event) => setEditing({ ...current, description: event.target.value })}
                    style={fieldStyle}
                  />
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Icon name="Terminal" size="sm" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>{command.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{command.description}</div>
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                {isEditing ? (
                  <>
                    <Button
                      size="sm"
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
                    <Button size="sm" variant="ghost" onClick={() => navigate(`/projects/${projectId}/harness/workshop/commands/${command.id}/implementation`)}>{uiText('harness.implementation.ui.24')}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(command)}>
                      {uiText('chat.edit.2b5f23')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (window.confirm(uiText('projects.delete.command.this.removes.the.shortcut.from.this.aa29d6', { value0: command.name }))) {
                          remove.mutate({ id: command.id, projectId });
                        }
                      }}
                      disabled={remove.isPending}
                    >
                      {uiText('chat.delete.8e7c13')}
                    </Button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
