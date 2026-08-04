import { Cpu } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import {
  consoleBodyStyle,
  consoleLabelStyle,
  consoleMainStyle,
  consolePanelContentStyle,
  consolePanelStyle,
  consoleSectionBodyStyle,
  consoleSidebarItemDescStyle,
  consoleSidebarItemNameStyle,
  consoleTabSectionsCss,
  consoleViewRootStyle,
} from '@/client/lilka/features/console/consoleViewLayout';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';
import { type AcpCatalogAgent, AcpCatalogGrid } from './AcpCatalogGrid';
import { AcpConnectionChip, type AcpConnectStatus, providerConnectStatus } from './AcpConnectionChip';

type AcpProvider = {
  id: string;
  name: string;
  command: string;
  args?: string[] | null;
  envData?: Record<string, string> | null;
  registryId?: string | null;
  lastTestStatus?: 'ok' | 'error' | null;
  lastTestError?: string | null;
  lastTestedAt?: Date | string | null;
  installedVersion?: string | null;
};

type AcpDraft = {
  name: string;
  command: string;
  args: string;
  env: string;
};

type PanelMode = 'catalog' | 'detail' | 'create';

const emptyDraft = (): AcpDraft => ({
  name: '',
  command: '',
  args: '',
  env: '',
});

const sectionBodyStyle = consoleSectionBodyStyle;

const labelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const labelTextStyle = consoleLabelStyle;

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

type StatusNotice = { text: string; tone: 'success' | 'error' | 'info' };

function StatusBanner({ notice }: { notice: StatusNotice }) {
  return (
    <InlineStatus tone={notice.tone === 'error' ? 'error' : notice.tone === 'info' ? 'info' : 'success'} compact>
      {notice.text}
    </InlineStatus>
  );
}

function resolvePanelStatus(provider: AcpProvider | null, testingIds: Set<string>): AcpConnectStatus {
  if (!provider) return 'idle';
  if (testingIds.has(provider.id)) return 'testing';
  return providerConnectStatus(provider);
}

/**
 * AcpView — Console surface for ACP providers with registry gallery and connection testing.
 */
export function AcpView() {
  const { consoleListSidebarHidden } = useWorkspaceChrome();
  const [searchParams, setSearchParams] = useSearchParams();
  const utils = trpc.useUtils();
  const providersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const registryQuery = trpc.acpRouter.queryAcpRegistry.useQuery();
  const providers = (providersQuery.data ?? []) as unknown as AcpProvider[];

  const [search, setSearch] = useState('');
  const [panelMode, setPanelMode] = useState<PanelMode>(() => (searchParams.get('install') === '1' ? 'catalog' : 'detail'));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AcpDraft>(emptyDraft());
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<StatusNotice | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AcpProvider | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [installingRegistryId, setInstallingRegistryId] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [testingIds, setTestingIds] = useState<Set<string>>(() => new Set());
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null);

  const showStatus = (text: string, tone: StatusNotice['tone'] = 'success') => setStatusNotice({ text, tone });
  const clearStatus = () => setStatusNotice(null);

  const selected = useMemo(() => providers.find((item) => item.id === selectedId) ?? null, [selectedId, providers]);

  useEffect(() => {
    if (selectedId || panelMode === 'create' || panelMode === 'catalog') return;
    const first = providers[0];
    if (first) {
      setSelectedId(first.id);
      setDraft(draftFromProvider(first));
    }
  }, [panelMode, selectedId, providers]);

  useEffect(() => {
    if (!selected || panelMode === 'create' || panelMode === 'catalog') return;
    setDraft(draftFromProvider(selected));
  }, [panelMode, selected]);

  useEffect(() => {
    if (searchParams.get('install') === '1') {
      setPanelMode('catalog');
      const next = new URLSearchParams(searchParams);
      next.delete('install');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const createMutation = trpc.acpRouter.createAcpProvider.useMutation({
    onSuccess: () => {
      void utils.acpRouter.queryAcpProviders.invalidate();
      void utils.acpRouter.queryAcpRegistry.invalidate();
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
      await utils.acpRouter.queryAcpRegistry.invalidate();
      setPendingDelete(null);
      setDeleteError(null);
      showStatus('Provedor ACP excluído.');
      if (selectedId === variables.id) {
        setSelectedId(null);
        setDraft(emptyDraft());
        setPanelMode(providers.length <= 1 ? 'catalog' : 'detail');
      }
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir provedor ACP.'),
  });

  const installMutation = trpc.acpRouter.installFromRegistry.useMutation({
    onSuccess: async (provider) => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      await utils.acpRouter.queryAcpRegistry.invalidate();
      const installed = provider as unknown as AcpProvider;
      setSelectedId(installed.id);
      setDraft(draftFromProvider(installed));
      setPanelMode('detail');
      if (installed.lastTestStatus === 'ok') {
        showStatus(`Provedor "${installed.name}" instalado e conectado.`);
      } else {
        showStatus(`Provedor "${installed.name}" instalado, mas o teste de conexão falhou.`, 'error');
      }
      setInstallError(installed.lastTestError ?? null);
    },
    onError: (err) => setInstallError(err.message || 'Falha ao instalar agente ACP.'),
    onSettled: () => setInstallingRegistryId(null),
  });

  const testMutation = trpc.acpRouter.testAcpProvider.useMutation({
    onMutate: (variables) => {
      setTestingIds((current) => new Set(current).add(String(variables.id)));
    },
    onSuccess: async (result) => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      const provider = result.provider as unknown as AcpProvider;
      if (provider.lastTestStatus === 'ok') {
        showStatus(`Conexão com "${provider.name}" validada.`);
        setInstallError(null);
      } else {
        showStatus(`Falha ao testar conexão com "${provider.name}".`, 'error');
        setInstallError(provider.lastTestError ?? result.error ?? 'Handshake ACP falhou.');
      }
    },
    onSettled: (_result, _error, variables) => {
      setTestingIds((current) => {
        const next = new Set(current);
        next.delete(String(variables.id));
        return next;
      });
    },
  });

  const filteredProviders = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return providers;
    return providers.filter((item) => `${item.name} ${commandPreview(item)}`.toLowerCase().includes(term));
  }, [search, providers]);

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const isTesting = testMutation.isPending;
  const canSave = draft.name.trim().length > 0 && draft.command.trim().length > 0 && !isSaving;

  const selectProvider = (provider: AcpProvider) => {
    setSelectedId(provider.id);
    setDraft(draftFromProvider(provider));
    setPanelMode('detail');
    setFormError(null);
    clearStatus();
  };

  const openCatalog = () => {
    setPanelMode('catalog');
    setFormError(null);
    clearStatus();
    setInstallError(null);
  };

  const startCreate = () => {
    setSelectedId(null);
    setDraft(emptyDraft());
    setPanelMode('create');
    setFormError(null);
    clearStatus();
  };

  const save = async () => {
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || !command) return;

    setFormError(null);
    clearStatus();

    const payload = {
      name,
      command,
      args: parseArgs(draft.args),
      envData: parseEnv(draft.env),
    };

    try {
      const result = (panelMode === 'create' || !selected
        ? await createMutation.mutateAsync(payload)
        : await updateMutation.mutateAsync({ id: selected.id, ...payload })) as unknown as AcpProvider;
      setSelectedId(result.id);
      setDraft(draftFromProvider(result));
      setPanelMode('detail');
      showStatus('Provedor ACP salvo.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const installFromRegistry = (registryId: string) => {
    setInstallingRegistryId(registryId);
    setInstallError(null);
    clearStatus();
    installMutation.mutate({ registryId });
  };

  const testConnection = () => {
    if (!selected) return;
    testMutation.mutate({ id: selected.id });
  };

  const selectedStatus = resolvePanelStatus(selected, testingIds);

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
              <div style={{ display: 'flex', gap: 4 }}>
                <Button variant="ghost" size="sm" iconOnly onClick={openCatalog} aria-label="Abrir catálogo ACP" style={{ height: 28, width: 28 }}>
                  <Icon name="Search" size="sm" />
                </Button>
                <Button variant="ghost" size="sm" iconOnly onClick={startCreate} aria-label="New ACP provider" style={{ height: 28, width: 28 }}>
                  <Icon name="Plus" size="sm" />
                </Button>
              </div>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }}>
                {statusNotice ? <StatusBanner notice={statusNotice} /> : null}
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
                  const active = panelMode === 'detail' && provider.id === selectedId;
                  const status = resolvePanelStatus(provider, testingIds);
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
                      <Icon name="Model" size="sm" style={{ marginTop: 2, flexShrink: 0, color: 'var(--lk-fg-2)' }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <div
                            style={{
                              ...consoleSidebarItemNameStyle,
                              color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                            }}
                          >
                            {provider.name}
                          </div>
                          <AcpConnectionChip status={status} />
                        </div>
                        <div className="lk-mono" style={consoleSidebarItemDescStyle}>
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
                      ? 'Instale um agente do catálogo para habilitar execução ACP.'
                      : 'A busca não encontrou provedores. Limpe o filtro para voltar à lista.'}
                  </InlineStatus>
                )}
              </div>
            </div>
          </WorkspaceSidebar>
        ) : null}

        <main style={consoleMainStyle} aria-label="ACP configuration">
          <div style={consolePanelStyle} role="tabpanel">
            {consoleListSidebarHidden && statusNotice ? (
              <div style={{ padding: '12px 16px 0' }}>
                <StatusBanner notice={statusNotice} />
              </div>
            ) : null}
            {panelMode === 'catalog' ? (
              <div style={{ ...consolePanelContentStyle, overflowY: 'auto' }}>
                <AcpCatalogGrid
                  agents={(registryQuery.data?.agents ?? []) as AcpCatalogAgent[]}
                  isLoading={registryQuery.isLoading}
                  errorMessage={installError ?? (registryQuery.isError ? 'Não foi possível carregar o catálogo ACP.' : null)}
                  installingId={installingRegistryId}
                  onInstall={installFromRegistry}
                  onCustomAgent={startCreate}
                />
              </div>
            ) : panelMode === 'create' || selected ? (
              <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
                <style>{consoleTabSectionsCss}</style>
                <CollapsibleCard
                  defaultExpanded
                  title={panelMode === 'create' ? 'Novo provedor ACP' : 'Configuração'}
                  subtitle="Comando, argumentos e variáveis de ambiente do provedor"
                  right={selected ? <AcpConnectionChip status={selectedStatus} /> : undefined}
                >
                  <div style={sectionBodyStyle}>
                    {selected?.registryId ? (
                      <InlineStatus compact>
                        Instalado do registry: {selected.registryId}
                        {selected.installedVersion ? ` · v${selected.installedVersion}` : ''}
                      </InlineStatus>
                    ) : null}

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

                    {selected?.lastTestError ? (
                      <div style={{ padding: '8px 10px', border: '1px solid var(--lk-divider)', borderRadius: 8, background: 'var(--lk-bg-2)' }}>
                        <button
                          type="button"
                          onClick={() => setExpandedErrorId((current) => (current === selected.id ? null : selected.id))}
                          aria-expanded={expandedErrorId === selected.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            background: 'none',
                            border: 0,
                            padding: 0,
                            color: 'var(--lk-fg-2)',
                            cursor: 'pointer',
                            fontSize: 12,
                          }}
                        >
                          <Icon name="ChevR" size="sm" style={{ transform: expandedErrorId === selected.id ? 'rotate(90deg)' : undefined }} />
                          {expandedErrorId === selected.id ? 'Esconder log' : 'Falha no teste - ver log'}
                        </button>
                        {expandedErrorId === selected.id ? (
                          <pre
                            style={{
                              margin: '8px 0 0',
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                              fontSize: 10.5,
                              color: 'var(--lk-fg-3)',
                              fontFamily: 'var(--lk-ff-mono)',
                            }}
                          >
                            {selected.lastTestError}
                          </pre>
                        ) : null}
                      </div>
                    ) : null}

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
                        {selected ? (
                          <Button variant="ghost" size="sm" disabled={isTesting || isSaving} onClick={testConnection}>
                            {isTesting ? 'Testando...' : 'Testar conexão'}
                          </Button>
                        ) : null}
                        <Button variant="ghost" size="sm" disabled={isSaving} onClick={openCatalog}>
                          Catálogo
                        </Button>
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
              </div>
            ) : (
              <div style={{ ...consolePanelContentStyle, flex: 1, display: 'grid', placeItems: 'center' }}>
                <EmptyState
                  icon={Cpu}
                  title="Instale um agente ACP"
                  description="Escolha um agente do registry oficial (Claude, Codex, Kiro, Cursor...) ou configure um provedor personalizado."
                  actions={[
                    { label: 'Abrir catálogo', variant: 'primary', onClick: openCatalog },
                    { label: 'Agente personalizado', variant: 'secondary', onClick: startCreate },
                  ]}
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
