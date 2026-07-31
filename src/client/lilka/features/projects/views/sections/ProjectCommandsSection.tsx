import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { HarnessSection } from '../../components/HarnessSection';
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

export function ProjectCommandsSection() {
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
    <HarnessSection
      id="harness-commands"
      icon="Terminal"
      title="Commands"
      description="Atalhos de prompt que pertencem ao projeto e podem ser usados por qualquer agente neste Harness."
    >
      <>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(140px, 1fr) minmax(220px, 2fr) auto', gap: 8, alignItems: 'end' }}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)' }}>Nome</span>
            <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="/revisar" style={fieldStyle} />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-3)' }}>Descrição</span>
            <input
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              placeholder="Revisa a alteração atual"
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
            {create.isPending ? 'Criando…' : 'Criar command'}
          </Button>
        </div>
        {create.isError || update.isError || remove.isError ? (
          <InlineStatus tone="error" role="alert">
            {create.error?.message ?? update.error?.message ?? remove.error?.message ?? 'Não foi possível salvar o command.'}
          </InlineStatus>
        ) : null}
        {commandsQuery.isLoading ? <InlineStatus compact>Carregando commands do Harness…</InlineStatus> : null}
        {!commandsQuery.isLoading && commands.length === 0 ? (
          <EmptyState
            icon="Terminal"
            title="Nenhum command neste projeto"
            description="Crie um atalho para um prompt recorrente deste projeto."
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
                    <input value={current.name} onChange={(event) => setEditing({ ...current, name: event.target.value })} style={fieldStyle} />
                    <input value={current.description} onChange={(event) => setEditing({ ...current, description: event.target.value })} style={fieldStyle} />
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
                      <Button size="sm" variant="ghost" onClick={() => remove.mutate({ id: command.id, projectId })} disabled={remove.isPending}>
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
    </HarnessSection>
  );
}
