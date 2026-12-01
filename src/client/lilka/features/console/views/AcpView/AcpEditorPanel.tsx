import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type AcpCatalogAgent, AcpCatalogGrid } from './AcpCatalogGrid';
import { AcpConnectionChip, type AcpConnectStatus, providerConnectStatus } from './AcpConnectionChip';

export type AcpProvider = {
  id: string;
  name: string;
  command: string;
  args?: string[] | null;
  envKeys?: string[];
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
  preserveEnvKeys: string[];
};

export type PanelMode = 'catalog' | 'detail' | 'create';

const emptyDraft = (): AcpDraft => ({
  name: '',
  command: '',
  args: '',
  env: '',
  preserveEnvKeys: [],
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

function draftFromProvider(provider: AcpProvider): AcpDraft {
  return {
    name: provider.name,
    command: provider.command ?? '',
    args: formatArgs(provider.args),
    env: '',
    preserveEnvKeys: [...(provider.envKeys ?? [])],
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
      setStatusNotice(uiText('console.acp.provider.deleted.2aa8d7'));
      onDeleted();
    },
    onError: (err) => setDeleteError(err.message || uiText('console.could.not.delete.the.acp.provider.1771e8')),
  });

  const installMutation = trpc.acpRouter.installFromRegistry.useMutation({
    onSuccess: async (result) => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      await utils.acpRouter.queryAcpRegistry.invalidate();
      const installed = result as unknown as AcpProvider;
      onCreated(installed.id);
      if (installed.lastTestStatus === 'ok') {
        setStatusNotice(uiText('console.provider.installed.and.connection.test.passed.e8298e', { value0: installed.name }));
      } else {
        setInstallError(installed.lastTestError ?? null);
        setStatusNotice(uiText('console.provider.installed.but.connection.test.failed.7cf3ec', { value0: installed.name }));
      }
    },
    onError: (err) => setInstallError(err.message || uiText('console.could.not.install.the.acp.agent.39e8d5')),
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
        setStatusNotice(uiText('console.connection.to.verified.2ae0c8', { value0: tested.name }));
        setInstallError(null);
      } else {
        setStatusNotice(uiText('console.connection.test.to.failed.4cad88', { value0: tested.name }));
        setInstallError(tested.lastTestError ?? result.error ?? uiText('components.acp.handshake.failed.22af23'));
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
      setStatusNotice(uiText('console.cursor.sign.in.opened.in.your.default.browser.complete.286ca6'));
      setInstallError(null);
    },
    onError: (err) => setFormError(err.message || uiText('console.could.not.start.cursor.sign.in.a01057')),
  });

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const isTesting = testMutation.isPending;
  const canSave = draft.name.trim().length > 0 && draft.command.trim().length > 0 && !isSaving;

  const save = async () => {
    const name = draft.name.trim();
    const command = draft.command.trim();
    if (!name || !command) {
      setFormError(uiText('console.acp.name.and.command.cannot.be.empty.6331cd'));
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
        : await updateMutation.mutateAsync({ id: provider.id, ...payload, preserveEnvKeys: draft.preserveEnvKeys })) as unknown as AcpProvider;
      onCreated(result.id);
      setStatusNotice(uiText('components.acp.provider.saved.01ce57'));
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
          errorMessage={installError ?? (registryQuery.isError ? uiText('console.could.not.load.the.acp.catalog.80ad4f') : null)}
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
        title={panelMode === 'create' ? uiText('console.new.acp.provider.76edad') : uiText('chat.settings.cfe85a')}
        subtitle={uiText('qa.acp.execution.boundary')}
        right={provider ? <AcpConnectionChip status={selectedStatus} /> : undefined}
      >
        <div style={sectionBodyStyle}>
          {provider?.registryId ? (
            <InlineStatus compact>
              {uiText('components.installed.from.registry.898a2c')} {provider.registryId}
              {provider.installedVersion ? ` · v${provider.installedVersion}` : ''}
            </InlineStatus>
          ) : null}

          <label style={labelStyle}>
            <span style={labelTextStyle}>{uiText('account.name.13030d')}</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              placeholder={uiText('components.my.acp.4faa54')}
              style={inputStyle}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: 10 }}>
            <label style={labelStyle}>
              <span style={labelTextStyle}>{uiText('components.command.b03980')}</span>
              <input
                value={draft.command}
                onChange={(event) => setDraft((current) => ({ ...current, command: event.target.value }))}
                placeholder="npx"
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              <span style={labelTextStyle}>{uiText('components.arguments.ed343d')}</span>
              <input
                value={draft.args}
                onChange={(event) => setDraft((current) => ({ ...current, args: event.target.value }))}
                placeholder="-y, @meu/acp-server"
                style={inputStyle}
              />
            </label>
          </div>

          {(provider?.envKeys?.length ?? 0) > 0 ? (
            <fieldset disabled={isSaving} style={{ display: 'grid', gap: 8 }}>
              <legend>{uiText('qa.acp.env.stored')}</legend>
              <p>{uiText('qa.acp.env.help')}</p>
              {provider!.envKeys!.map((key) => (
                <label key={key} style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={draft.preserveEnvKeys.includes(key)}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        preserveEnvKeys: event.target.checked ? [...current.preserveEnvKeys, key] : current.preserveEnvKeys.filter((item) => item !== key),
                      }))
                    }
                  />
                  <code>{key} · ••••••••</code>
                </label>
              ))}
            </fieldset>
          ) : null}
          <label style={labelStyle}>
            <span style={labelTextStyle}>{uiText('qa.acp.env.replacements')}</span>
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
                {expandedErrorId === provider.id ? uiText('components.hide.log.22820b') : uiText('console.test.failed.view.log.3f12da')}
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
                {uiText('chat.delete.8e7c13')}
              </Button>
            ) : (
              <div />
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {provider ? (
                <Button variant="ghost" size="sm" disabled={isTesting || isSaving} onClick={testConnection}>
                  {isTesting ? uiText('components.testing.982c61') : uiText('console.test.connection.c24ce0')}
                </Button>
              ) : null}
              {provider?.registryId === 'cursor' ? (
                <Button variant="ghost" size="sm" disabled={loginMutation.isPending || isSaving} onClick={login}>
                  {loginMutation.isPending ? uiText('components.opening.sign.in.c52622') : uiText('components.sign.in.5cc159')}
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" disabled={isSaving} onClick={onOpenCatalog}>
                {uiText('console.catalog.d92b81')}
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
                {uiText('components.discard.63a77c')}
              </Button>
              <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={!canSave} onClick={save}>
                {isSaving ? uiText('common.saving') : uiText('chat.save.93bf2d')}
              </Button>
            </div>
          </div>
        </div>
      </CollapsibleCard>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={uiText('console.delete.acp.provider.f059ac')}
        message={pendingDelete ? uiText('console.delete.from.this.installation.agents.or.harness.references.9ec43d', { value0: pendingDelete.name }) : ''}
        confirmLabel={uiText('chat.delete.8e7c13')}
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
