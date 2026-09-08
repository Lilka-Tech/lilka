import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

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
          <h2 style={{ margin: 0, color: 'var(--lk-fg)', fontSize: 13, fontWeight: 650 }}>Novo comando</h2>
          <p style={{ margin: '3px 0 0', color: 'var(--lk-fg-3)', fontSize: 11.5 }}>Crie um atalho reutilizável pelos agentes e automações deste projeto.</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(140px, 1fr) minmax(220px, 2fr) auto', gap: 8, alignItems: 'end' }}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)' }}>Nome</span>
            <input
              name="command-name"
              autoComplete="off"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="Ex.: /revisar…"
              style={fieldStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)' }}>Descrição</span>
            <input
              value={draft.description}
              name="command-description"
              autoComplete="off"
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              placeholder="Ex.: Revise as alterações atuais…"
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
            {create.isPending ? 'Criando…' : 'Criar comando'}
          </Button>
        </div>
      </section>
      {create.isError || update.isError || remove.isError ? (
        <InlineStatus tone="error" role="alert">
          {create.error?.message ?? update.error?.message ?? remove.error?.message ?? 'Não foi possível salvar o comando. Revise os campos e tente novamente.'}
        </InlineStatus>
      ) : null}
      {commandsQuery.isLoading ? <InlineStatus compact>Carregando comandos…</InlineStatus> : null}
      {commandsQuery.isError ? (
        <EmptyState
          icon="Terminal"
          title="Não foi possível carregar os comandos"
          description={commandsQuery.error?.message ?? 'Tente novamente para consultar os comandos deste projeto.'}
          density="inline"
          tone="error"
          actions={[{ label: 'Tentar novamente', onClick: () => void commandsQuery.refetch() }]}
        />
      ) : null}
      {!commandsQuery.isLoading && !commandsQuery.isError && commands.length === 0 ? (
        <EmptyState
          icon="Terminal"
          title="Nenhum comando neste projeto"
          description="Use o formulário acima para criar o primeiro atalho deste projeto."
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
              style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, background: 'var(--lk-bg-2)', display: 'grid', gap: 8 }}
            >
              {isEditing ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(130px, 1fr) minmax(220px, 2fr)', gap: 8 }}>
                  <input
                    aria-label="Nome do comando"
                    name={`command-name-${current.id}`}
                    autoComplete="off"
                    value={current.name}
                    onChange={(event) => setEditing({ ...current, name: event.target.value })}
                    style={fieldStyle}
                  />
                  <input
                    aria-label="Descrição do comando"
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
                      Salvar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(command)}>
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (window.confirm(`Excluir o comando “${command.name}”? Esta ação remove o atalho deste projeto.`)) {
                          remove.mutate({ id: command.id, projectId });
                        }
                      }}
                      disabled={remove.isPending}
                    >
                      Excluir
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
