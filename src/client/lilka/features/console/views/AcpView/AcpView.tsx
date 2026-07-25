import { Cpu } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import {
  consoleBodyStyle,
  consoleMainStyle,
  consolePanelContentStyle,
  consolePanelStyle,
  consoleTabSectionsCss,
  consoleViewRootStyle,
} from '@/client/lilka/features/console/consoleViewLayout';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc, trpcClient } from '@/client/lilka/service';

type AcpProvider = {
  id: string;
  name: string;
  command: string;
  args?: string[] | null;
  envData?: Record<string, string> | null;
};

type AcpDynamicOption = {
  name: string;
  type: 'select' | 'toggle';
  label?: string;
  description?: string;
  values?: string[];
  defaultValue?: string | boolean;
};

type AcpDraft = {
  name: string;
  command: string;
  args: string;
  env: string;
};

const emptyDraft = (): AcpDraft => ({
  name: '',
  command: '',
  args: '',
  env: '',
});

const sectionBodyStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const labelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const labelTextStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
};

const optionsSectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  padding: 12,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
};

const optionRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '6px 0',
};

function parseArgs(raw: string): string[] {
  return raw
    .split(',')
    .map((a) => a.trim())
    .filter((a) => a.length > 0);
}

function parseEnv(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

function formatArgs(args: string[] | null | undefined): string {
  return (args ?? []).join(', ');
}

function formatEnv(envData: Record<string, string> | null | undefined): string {
  return Object.entries(envData ?? {})
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

function draftFromProvider(provider: AcpProvider): AcpDraft {
  return {
    name: provider.name,
    command: provider.command ?? '',
    args: formatArgs(provider.args),
    env: formatEnv(provider.envData),
  };
}

function commandPreview(provider: AcpProvider): string {
  return [provider.command, ...(provider.args ?? [])].filter(Boolean).join(' ') || 'Comando não configurado';
}

/**
 * AcpView — Console CRUD surface for ACP (Agent Communication Protocol) providers.
 */
export function AcpView() {
  const { consoleListSidebarHidden } = useWorkspaceChrome();
  const utils = trpc.useUtils();
  const providersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const providers = (providersQuery.data ?? []) as unknown as AcpProvider[];

  const [search, setSearch] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AcpDraft>(emptyDraft());
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AcpProvider | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [discoveredOptions, setDiscoveredOptions] = useState<AcpDynamicOption[]>([]);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  const selected = useMemo(() => providers.find((item) => item.id === selectedId) ?? null, [selectedId, providers]);

  useEffect(() => {
    if (selectedId || isCreating) return;
    const first = providers[0];
    if (first) {
      setSelectedId(first.id);
      setDraft(draftFromProvider(first));
    }
  }, [isCreating, selectedId, providers]);

  useEffect(() => {
    if (!selected || isCreating) return;
    setDraft(draftFromProvider(selected));
  }, [isCreating, selected]);

  const createMutation = trpc.acpRouter.createAcpProvider.useMutation({
    onSuccess: () => {
      void utils.acpRouter.queryAcpProviders.invalidate();
    },
  });

  const updateMutation = trpc.acpRouter.updateAcpProvider.useMutation({
    onSuccess: () => {
      void utils.acpRouter.queryAcpProviders.invalidate();
    },
  });

  const deleteMutation = trpc.acpRouter.deleteAcpProvider.useMutation({
    onSuccess: async (_, variables) => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      setPendingDelete(null);
      setDeleteError(null);
      setStatusMessage('Provedor ACP excluído.');
      if (selectedId === variables.id) {
        setSelectedId(null);
        setDraft(emptyDraft());
      }
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir provedor ACP.'),
  });

  const filteredProviders = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return providers;
    return providers.filter((item) => `${item.name} ${commandPreview(item)}`.toLowerCase().includes(term));
  }, [search, providers]);

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const canSave = draft.name.trim().length > 0 && draft.command.trim().length > 0 && !isSaving;

  const selectProvider = (provider: AcpProvider) => {
    setSelectedId(provider.id);
    setDraft(draftFromProvider(provider));
    setIsCreating(false);
    setFormError(null);
    setStatusMessage(null);
    setDiscoveredOptions([]);
    setDiscoveryError(null);
  };

  const startCreate = () => {
    setSelectedId(null);
    setDraft(emptyDraft());
    setIsCreating(true);
    setFormError(null);
    setStatusMessage(null);
    setDiscoveredOptions([]);
    setDiscoveryError(null);
  };

  const save = async () => {
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || !command) return;

    setFormError(null);
    setStatusMessage(null);

    const payload = {
      name,
      command,
      args: parseArgs(draft.args),
      envData: parseEnv(draft.env),
    };

    try {
      const result = (isCreating || !selected
        ? await createMutation.mutateAsync(payload)
        : await updateMutation.mutateAsync({ id: selected.id, ...payload })) as unknown as AcpProvider;
      setSelectedId(result.id);
      setDraft(draftFromProvider(result));
      setIsCreating(false);
      setStatusMessage('Provedor ACP salvo.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const discoverOptions = async () => {
    if (!selected) return;
    setIsDiscovering(true);
    setDiscoveryError(null);
    setDiscoveredOptions([]);

    try {
      const result = await trpcClient.acpRouter.discoverOptions.mutate({
        acpCommand: selected.command,
        acpArgs: selected.args?.length ? JSON.stringify(selected.args) : null,
        acpEnv: selected.envData ? JSON.stringify(selected.envData) : null,
      });
      const options = (result as { options?: AcpDynamicOption[] })?.options ?? [];
      setDiscoveredOptions(options);
      if (options.length === 0) {
        setDiscoveryError('Nenhuma opção dinâmica foi encontrada neste provedor.');
      }
    } catch (err) {
      setDiscoveryError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsDiscovering(false);
    }
  };

  return (
    <section style={consoleViewRootStyle} aria-label="ACP">
      <div style={consoleBodyStyle}>
        {!consoleListSidebarHidden ? (
          <WorkspaceSidebar
            title={`ACP · ${providers.length}`}
            icon="Model"
            ariaLabel="ACP providers"
            minWidth={240}
            maxWidth={400}
            hideCollapseToggle
            headerAccessory={
              <Button variant="ghost" size="sm" iconOnly onClick={startCreate} aria-label="New ACP provider" style={{ height: 28, width: 28 }}>
                <Icon name="Plus" size="sm" />
              </Button>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }}>
                {statusMessage ? (
                  <InlineStatus tone="success" compact>
                    {statusMessage}
                  </InlineStatus>
                ) : null}
                <div style={{ position: 'relative' }}>
                  <Icon
                    name="Search"
                    size="sm"
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }}
                  />
                  <input
                    aria-label="Search ACP providers"
                    placeholder="Search ACP..."
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    style={{ ...inputStyle, paddingLeft: 28 }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', padding: '0 10px 12px', gap: 6, flex: 1, minHeight: 0, overflowY: 'auto' }}>
                {filteredProviders.map((provider) => {
                  const active = !isCreating && provider.id === selectedId;
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      onClick={() => selectProvider(provider)}
                      aria-current={active ? 'page' : undefined}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 12,
                        padding: '10px 12px',
                        borderRadius: 8,
                        border: `1px solid ${active ? 'var(--lk-border)' : 'transparent'}`,
                        background: active ? 'var(--lk-panel)' : 'transparent',
                        boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                        textAlign: 'left',
                        cursor: 'pointer',
                        width: '100%',
                      }}
                    >
                      <Icon name="Model" size="sm" style={{ marginTop: 2, flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 500,
                            fontSize: 13,
                            lineHeight: 1.35,
                            color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {provider.name}
                        </div>
                        <div
                          className="lk-mono"
                          style={{
                            fontSize: 11.5,
                            lineHeight: 1.35,
                            color: 'var(--lk-fg-3)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {commandPreview(provider)}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {providersQuery.isLoading ? <InlineStatus compact>Carregando provedores ACP...</InlineStatus> : null}
                {providersQuery.isError ? (
                  <InlineStatus tone="error" compact>
                    Não foi possível carregar provedores ACP. Verifique o serviço local.
                  </InlineStatus>
                ) : null}
                {filteredProviders.length === 0 && !providersQuery.isLoading && !providersQuery.isError && (
                  <InlineStatus compact>
                    {providers.length === 0
                      ? 'Cadastre um provedor ACP para habilitar execução de agentes via protocolo.'
                      : 'A busca não encontrou provedores. Limpe o filtro para voltar à lista.'}
                  </InlineStatus>
                )}
              </div>
            </div>
          </WorkspaceSidebar>
        ) : null}

        <main style={consoleMainStyle} aria-label="ACP configuration">
          <div style={consolePanelStyle} role="tabpanel">
            {isCreating || selected ? (
              <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
                <style>{consoleTabSectionsCss}</style>
                <CollapsibleCard
                  defaultExpanded
                  title={isCreating ? 'Novo provedor ACP' : 'Configuração'}
                  subtitle="Comando, argumentos e variáveis de ambiente do provedor"
                >
                  <div style={sectionBodyStyle}>
                    <label style={labelStyle}>
                      <span style={labelTextStyle}>Nome</span>
                      <input
                        value={draft.name}
                        onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                        placeholder="meu-acp"
                        style={inputStyle}
                      />
                    </label>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
                      <label style={labelStyle}>
                        <span style={labelTextStyle}>Comando</span>
                        <input
                          value={draft.command}
                          onChange={(event) => setDraft((current) => ({ ...current, command: event.target.value }))}
                          placeholder="npx"
                          style={inputStyle}
                        />
                      </label>
                      <label style={labelStyle}>
                        <span style={labelTextStyle}>Argumentos</span>
                        <input
                          value={draft.args}
                          onChange={(event) => setDraft((current) => ({ ...current, args: event.target.value }))}
                          placeholder="-y, @meu/acp-server"
                          style={inputStyle}
                        />
                      </label>
                    </div>

                    <label style={labelStyle}>
                      <span style={labelTextStyle}>Variáveis de ambiente</span>
                      <textarea
                        value={draft.env}
                        onChange={(event) => setDraft((current) => ({ ...current, env: event.target.value }))}
                        placeholder="API_KEY=sk-..."
                        rows={4}
                        style={{ ...inputStyle, height: 'auto', padding: '8px 10px', resize: 'vertical', fontFamily: 'var(--lk-ff-mono)' }}
                      />
                    </label>

                    {formError && (
                      <InlineStatus tone="error" compact>
                        {formError}
                      </InlineStatus>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      {selected ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Icon name="Trash" size="sm" />}
                          disabled={deleteMutation.isPending || isSaving}
                          onClick={() => {
                            setPendingDelete(selected);
                            setDeleteError(null);
                          }}
                        >
                          Excluir
                        </Button>
                      ) : (
                        <div />
                      )}
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isSaving}
                          onClick={() => {
                            if (selected) selectProvider(selected);
                            else startCreate();
                          }}
                        >
                          Descartar
                        </Button>
                        <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={!canSave} onClick={save}>
                          {isSaving ? 'Salvando...' : 'Salvar'}
                        </Button>
                      </div>
                    </div>
                  </div>
                </CollapsibleCard>

                {selected && (
                  <CollapsibleCard
                    defaultExpanded={false}
                    title="Opções dinâmicas"
                    subtitle="Modos e modelos expostos pelo processo ACP"
                    right={
                      <Button variant="ghost" size="sm" disabled={isDiscovering} onClick={discoverOptions}>
                        {isDiscovering ? 'Descobrindo...' : 'Descobrir opções'}
                      </Button>
                    }
                  >
                    <div style={sectionBodyStyle}>
                      {discoveryError && (
                        <InlineStatus tone="info" compact>
                          {discoveryError}
                        </InlineStatus>
                      )}

                      {discoveredOptions.length > 0 && (
                        <div style={optionsSectionStyle}>
                          {discoveredOptions.map((option) => (
                            <div key={option.name} style={optionRowStyle}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--lk-fg)' }}>{option.label ?? option.name}</div>
                                {option.description && <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{option.description}</div>}
                              </div>
                              {option.type === 'select' && option.values ? (
                                <select style={{ ...inputStyle, width: 'auto', minWidth: 120 }} defaultValue={(option.defaultValue as string) ?? ''} disabled>
                                  {option.values.map((val) => (
                                    <option key={val} value={val}>
                                      {val}
                                    </option>
                                  ))}
                                </select>
                              ) : option.type === 'toggle' ? (
                                <Chip tone={option.defaultValue === true ? 'ok' : 'default'}>{option.defaultValue === true ? 'Ativado' : 'Desativado'}</Chip>
                              ) : null}
                            </div>
                          ))}
                          <InlineStatus compact>Estas opções são apenas uma prévia. Configure os valores no painel do agente.</InlineStatus>
                        </div>
                      )}
                    </div>
                  </CollapsibleCard>
                )}
              </div>
            ) : (
              <div style={{ ...consolePanelContentStyle, flex: 1, display: 'grid', placeItems: 'center' }}>
                <EmptyState
                  icon={Cpu}
                  title="Configure an ACP provider"
                  description="ACP providers let agents run via Agent Communication Protocol. Create a provider or select an existing one to review command, args and environment."
                  actions={[{ label: 'New ACP provider', variant: 'primary', onClick: startCreate }]}
                />
              </div>
            )}
          </div>
        </main>
      </div>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Excluir provedor ACP?"
        message={pendingDelete ? `Isso remove "${pendingDelete.name}" das configurações do workspace.` : ''}
        confirmLabel="Excluir"
        variant="danger"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
        onCancel={() => {
          if (deleteMutation.isPending) return;
          setPendingDelete(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteMutation.mutate({ id: pendingDelete.id });
        }}
      />
    </section>
  );
}
