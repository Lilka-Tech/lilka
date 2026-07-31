import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import {
  harnessEntityItemStyle,
  harnessPageGroupDescStyle,
  harnessPageGroupHeaderStyle,
  harnessPageGroupTitleStyle,
  workshopContentInnerStyle,
  workshopContentStyle,
  workshopFieldGroupStyle,
  workshopSectionBodyStyle,
  workshopSectionCardStyle,
  workshopSectionHeaderStyle,
} from '@/client/lilka/features/workshop/workshopUiShared';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';

type CommandDraft = { id?: string; name: string; description: string; inputTemplate: string };
type ProjectCommand = { id: string; name: string; description: string; inputTemplate?: string | null };

const fieldStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  minHeight: 30,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '6px 10px',
  fontSize: 12.5,
  boxSizing: 'border-box',
};

const sectionTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
};

const sectionSubtitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.4,
};

const blankDraft = (): CommandDraft => ({ name: '', description: '', inputTemplate: '' });

export function WorkshopCommandsPanel({ showSuccess }: { showSuccess: (message: string) => void }) {
  const { workshopSidebarHidden } = useWorkspaceChrome();
  const utils = trpc.useUtils();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CommandDraft>(blankDraft);

  useEffect(() => {
    if (projects.length === 0) return setProjectId(null);
    if (!projectId || !projects.some((project) => project.id === projectId)) setProjectId(projects[0]?.id ?? null);
  }, [projectId, projects]);

  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId), staleTime: 10_000 });
  const invalidate = () => projectId && utils.commandRouter.queryCommands.invalidate({ projectId });
  const create = trpc.commandRouter.createCommand.useMutation({
    onSuccess: () => {
      setDraft(blankDraft());
      showSuccess('Comando criado no projeto');
      void invalidate();
    },
  });
  const update = trpc.commandRouter.updateCommand.useMutation({
    onSuccess: () => {
      setDraft(blankDraft());
      showSuccess('Comando atualizado');
      void invalidate();
    },
  });
  const remove = trpc.commandRouter.deleteCommand.useMutation({ onSuccess: () => void invalidate() });
  const commands = (commandsQuery.data ?? []) as ProjectCommand[];
  const selectedProject = projects.find((project) => project.id === projectId);
  const editing = Boolean(draft.id);

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
      {!workshopSidebarHidden ? (
        <WorkspaceSidebar
          title={`Projetos · ${projects.length}`}
          icon="FolderOpen"
          ariaLabel="Projetos para commands"
          minWidth={240}
          maxWidth={400}
          hideCollapseToggle
        >
          <nav aria-label="Projetos" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {projects.map((project) => {
              const active = project.id === projectId;
              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => {
                    setProjectId(project.id);
                    setDraft(blankDraft());
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    minHeight: 32,
                    width: '100%',
                    borderRadius: 6,
                    border: active ? '1px solid var(--lk-accent)' : '1px solid transparent',
                    background: active ? 'var(--lk-accent-soft)' : 'transparent',
                    color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                    padding: '0 8px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    fontSize: 12.5,
                  }}
                >
                  <Icon name="FolderOpen" size="sm" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</span>
                </button>
              );
            })}
          </nav>
        </WorkspaceSidebar>
      ) : null}

      <main style={workshopContentStyle} aria-label="Editor de comandos do projeto">
        {!projectId ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 300 }}>
            <EmptyState
              icon="FolderOpen"
              title="Crie um projeto primeiro"
              description="Commands pertencem a um projeto. Selecione ou crie um projeto para começar a organizá-los."
              density="fill"
            />
          </div>
        ) : (
          <div style={workshopContentInnerStyle}>
            {/* Page Group Header */}
            <header style={harnessPageGroupHeaderStyle}>
              <h1 style={harnessPageGroupTitleStyle}>Comandos · {selectedProject?.name}</h1>
              <p style={harnessPageGroupDescStyle}>
                Atalhos de prompt compartilhados por todos os agentes deste projeto. Defina templates reutilizáveis para agilizar interações comuns.
              </p>
            </header>

            {/* Form Section Card */}
            <section style={workshopSectionCardStyle} aria-label={editing ? 'Editar comando' : 'Novo comando'}>
              <div style={workshopSectionHeaderStyle}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <h2 style={sectionTitleStyle}>{editing ? 'Editar comando' : 'Novo comando'}</h2>
                  <p style={sectionSubtitleStyle}>{editing ? 'Modifique os campos e salve as alterações.' : 'Preencha os campos para criar um novo atalho.'}</p>
                </div>
                {editing ? (
                  <Button size="sm" variant="ghost" onClick={() => setDraft(blankDraft())}>
                    Cancelar
                  </Button>
                ) : null}
              </div>

              <div style={workshopSectionBodyStyle}>
                <div style={workshopFieldGroupStyle}>
                  <label style={{ display: 'grid', gap: 4 }}>
                    <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Nome</span>
                    <input
                      value={draft.name}
                      placeholder="/revisar"
                      onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                      style={fieldStyle}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 4 }}>
                    <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Descrição</span>
                    <input
                      value={draft.description}
                      placeholder="Revisa as alterações atuais"
                      onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                      style={fieldStyle}
                    />
                  </label>
                </div>
                <label style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Template de entrada (opcional)</span>
                  <textarea
                    value={draft.inputTemplate}
                    placeholder="Instruções do comando. Use {{input}} para a entrada do usuário."
                    onChange={(event) => setDraft({ ...draft, inputTemplate: event.target.value })}
                    style={{ ...fieldStyle, minHeight: 78, resize: 'vertical' }}
                  />
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Button
                    size="sm"
                    disabled={!draft.name.trim() || !draft.description.trim() || create.isPending || update.isPending}
                    onClick={() => {
                      const data = {
                        projectId,
                        name: draft.name.trim(),
                        description: draft.description.trim(),
                        inputTemplate: draft.inputTemplate.trim() || null,
                      };
                      if (draft.id) update.mutate({ id: draft.id, ...data });
                      else create.mutate(data);
                    }}
                  >
                    {editing ? 'Salvar alterações' : 'Criar comando'}
                  </Button>
                  {(create.isPending || update.isPending) && (
                    <InlineStatus compact tone="info">
                      {editing ? 'Salvando…' : 'Criando…'}
                    </InlineStatus>
                  )}
                </div>
                {create.isError || update.isError ? (
                  <InlineStatus tone="error" role="alert">
                    {create.error?.message ?? update.error?.message ?? 'Não foi possível salvar o comando.'}
                  </InlineStatus>
                ) : null}
              </div>
            </section>

            {/* Commands List Section Card */}
            <section style={workshopSectionCardStyle} aria-label="Comandos existentes">
              <div style={workshopSectionHeaderStyle}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <h2 style={sectionTitleStyle}>Comandos existentes</h2>
                  <p style={sectionSubtitleStyle}>
                    {commandsQuery.isLoading ? 'Carregando…' : `${commands.length} comando${commands.length !== 1 ? 's' : ''} neste projeto`}
                  </p>
                </div>
              </div>

              <div style={workshopSectionBodyStyle}>
                {commandsQuery.isLoading ? (
                  <InlineStatus compact tone="info">
                    Carregando comandos…
                  </InlineStatus>
                ) : commands.length === 0 ? (
                  <EmptyState icon="Terminal" title="Nenhum comando neste projeto" description="Crie o primeiro atalho de prompt acima." density="inline" />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {commands.map((command) => (
                      <article key={command.id} style={harnessEntityItemStyle}>
                        <Icon name="Terminal" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--lk-fg)' }}>{command.name}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 1 }}>{command.description}</div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setDraft({ id: command.id, name: command.name, description: command.description, inputTemplate: command.inputTemplate ?? '' })
                            }
                          >
                            Editar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => remove.mutate({ id: command.id, projectId })} disabled={remove.isPending}>
                            Excluir
                          </Button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                {remove.isError ? (
                  <InlineStatus tone="error" role="alert">
                    {remove.error?.message ?? 'Não foi possível remover o comando.'}
                  </InlineStatus>
                ) : null}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
