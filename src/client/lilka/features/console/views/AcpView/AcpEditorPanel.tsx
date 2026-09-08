import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { trpc } from '@/client/lilka/service';
import { type AcpCatalogAgent, AcpCatalogGrid } from './AcpCatalogGrid';
import { AcpConnectionChip, type AcpConnectStatus, providerConnectStatus } from './AcpConnectionChip';

export type AcpProvider = {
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

export type PanelMode = 'catalog' | 'detail' | 'create';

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

function resolvePanelStatus(provider: AcpProvider | null, testingIds: Set<string>): AcpConnectStatus {
  if (!provider) return 'idle';
  if (testingIds.has(provider.id)) return 'testing';
  return providerConnectStatus(provider);
}

export interface AcpEditorPanelProps {
  provider: AcpProvider | null;
  panelMode: PanelMode;
  onCreated: (id: string) => void;
  onDeleted: () => void;
  onOpenCatalog: () => void;
}

export function AcpEditorPanel({ provider, panelMode, onCreated, onDeleted, onOpenCatalog }: AcpEditorPanelProps) {
  const utils = trpc.useUtils();
  const registryQuery = trpc.acpRouter.queryAcpRegistry.useQuery();

  const [draft, setDraft] = useState<AcpDraft>(provider ? draftFromProvider(provider) : emptyDraft());
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AcpProvider | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [installingRegistryId, setInstallingRegistryId] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [testingIds, setTestingIds] = useState<Set<string>>(() => new Set());
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null);

  useEffect(() => {
    if (provider && panelMode === 'detail') setDraft(draftFromProvider(provider));
    else if (panelMode === 'create') setDraft(emptyDraft());
  }, [provider, panelMode]);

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
    onSuccess: async () => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      await utils.acpRouter.queryAcpRegistry.invalidate();
      setPendingDelete(null);
      setDeleteError(null);
      setStatusNotice('Provedor ACP excluído.');
      onDeleted();
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir provedor ACP.'),
  });

  const installMutation = trpc.acpRouter.installFromRegistry.useMutation({
    onSuccess: async (result) => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      await utils.acpRouter.queryAcpRegistry.invalidate();
      const installed = result as unknown as AcpProvider;
      onCreated(installed.id);
      if (installed.lastTestStatus === 'ok') {
        setStatusNotice(`Provedor "${installed.name}" instalado com teste de conexão validado.`);
      } else {
        setInstallError(installed.lastTestError ?? null);
        setStatusNotice(`Provedor "${installed.name}" instalado, mas o teste de conexão falhou.`);
      }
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
      const tested = result.provider as unknown as AcpProvider;
      if (tested.lastTestStatus === 'ok') {
        setStatusNotice(`Conexão com "${tested.name}" validada.`);
        setInstallError(null);
      } else {
        setStatusNotice(`Falha ao testar conexão com "${tested.name}".`);
        setInstallError(tested.lastTestError ?? result.error ?? 'Handshake ACP falhou.');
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

  const loginMutation = trpc.acpRouter.loginAcpProvider.useMutation({
    onSuccess: () => {
      setStatusNotice('O login do Cursor foi aberto no navegador padrão. Conclua-o e teste a conexão.');
      setInstallError(null);
    },
    onError: (err) => setFormError(err.message || 'Não foi possível iniciar o login do Cursor.'),
  });

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const isTesting = testMutation.isPending;
  const canSave = draft.name.trim().length > 0 && draft.command.trim().length > 0 && !isSaving;

  const save = async () => {
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || !command) {
      setFormError('Nome e comando do ACP não podem ficar vazios.');
      return;
    }

    setFormError(null);
    setStatusNotice(null);

    const payload = {
      name,
      command,
      args: parseArgs(draft.args),
      envData: parseEnv(draft.env),
    };

    try {
      const result = (panelMode === 'create' || !provider
        ? await createMutation.mutateAsync(payload)
        : await updateMutation.mutateAsync({ id: provider.id, ...payload })) as unknown as AcpProvider;
      onCreated(result.id);
      setStatusNotice('Provedor ACP salvo.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  const installFromRegistry = (registryId: string) => {
    setInstallingRegistryId(registryId);
    setInstallError(null);
    setStatusNotice(null);
    installMutation.mutate({ registryId });
  };

  const testConnection = () => {
    if (!provider) return;
    testMutation.mutate({ id: provider.id });
  };

  const login = () => {
    if (!provider) return;
    setFormError(null);
    loginMutation.mutate({ id: provider.id });
  };

  const selectedStatus = resolvePanelStatus(provider, testingIds);

  if (panelMode === 'catalog') {
    return (
      <>
        {statusNotice && (
          <InlineStatus tone="success" compact>
            {statusNotice}
          </InlineStatus>
        )}
        <AcpCatalogGrid
          agents={(registryQuery.data?.agents ?? []) as AcpCatalogAgent[]}
          isLoading={registryQuery.isLoading}
          errorMessage={installError ?? (registryQuery.isError ? 'Não foi possível carregar o catálogo ACP.' : null)}
          installingId={installingRegistryId}
          onInstall={installFromRegistry}
          onCustomAgent={() => onCreated('')}
        />
      </>
    );
  }

  return (
    <>
      {statusNotice && (
        <InlineStatus tone="success" compact>
          {statusNotice}
        </InlineStatus>
      )}

      <CollapsibleCard
        defaultExpanded
        title={panelMode === 'create' ? 'Novo provedor ACP' : 'Configuração'}
        subtitle="Comando, argumentos e variáveis de ambiente do provedor"
        right={provider ? <AcpConnectionChip status={selectedStatus} /> : undefined}
      >
        <div style={sectionBodyStyle}>
          {provider?.registryId ? (
            <InlineStatus compact>
              Instalado do registry: {provider.registryId}
              {provider.installedVersion ? ` · v${provider.installedVersion}` : ''}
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

          {provider?.lastTestError ? (
            <div style={{ padding: '8px 10px', border: '1px solid var(--lk-divider)', borderRadius: 8, background: 'var(--lk-bg-2)' }}>
              <button
                type="button"
                onClick={() => setExpandedErrorId((current) => (current === provider.id ? null : provider.id))}
                aria-expanded={expandedErrorId === provider.id}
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
                <Icon name="ChevR" size="sm" style={{ transform: expandedErrorId === provider.id ? 'rotate(90deg)' : undefined }} />
                {expandedErrorId === provider.id ? 'Esconder log' : 'Falha no teste - ver log'}
              </button>
              {expandedErrorId === provider.id ? (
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
                  {provider.lastTestError}
                </pre>
              ) : null}
            </div>
          ) : null}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            {provider ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Icon name="Trash" size="sm" />}
                disabled={deleteMutation.isPending || isSaving}
                onClick={() => {
                  setPendingDelete(provider);
                  setDeleteError(null);
                }}
              >
                Excluir
              </Button>
            ) : (
              <div />
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {provider ? (
                <Button variant="ghost" size="sm" disabled={isTesting || isSaving} onClick={testConnection}>
                  {isTesting ? 'Testando...' : 'Testar conexão'}
                </Button>
              ) : null}
              {provider?.registryId === 'cursor' ? (
                <Button variant="ghost" size="sm" disabled={loginMutation.isPending || isSaving} onClick={login}>
                  {loginMutation.isPending ? 'Abrindo login...' : 'Fazer login'}
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" disabled={isSaving} onClick={onOpenCatalog}>
                Catálogo
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={isSaving}
                onClick={() => {
                  if (provider) setDraft(draftFromProvider(provider));
                  else setDraft(emptyDraft());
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

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Excluir provedor ACP?"
        message={
          pendingDelete
            ? `Excluir "${pendingDelete.name}" desta instalação? Agentes ou referências no Harness bloqueiam a exclusão. A instalação local do registry também será removida quando nenhuma outra configuração ACP a utiliza.`
            : ''
        }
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
    </>
  );
}
