import { type CSSProperties, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { consoleLabelStyle, consoleSectionBodyStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type AcpCatalogAgent, AcpCatalogGrid } from './AcpCatalogGrid';
import { AcpConnectionChip, type AcpConnectStatus, providerConnectStatus } from './AcpConnectionChip';
import styles from './AcpEditorPanel.module.css';

export type AcpProvider = {
  id: string;
  name: string;
  command: string;
  args?: string[] | null;
  envKeys?: string[];
  registryId?: string | null;
  profileMode?: 'default' | 'isolated' | 'auth_overlay' | null;
  managedHomeDir?: string | null;
  sharedHomeDir?: string | null;
  authLabel?: string | null;
  discoveredModels?: Array<{ slug: string; name: string; optionId: string }> | null;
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
  profileMode: 'default' | 'isolated' | 'auth_overlay';
  authLabel: string;
  preserveEnvKeys: string[];
};

const LOGIN_CAPABLE_REGISTRIES = new Set([
  'cursor',
  'github-copilot-cli',
  'codex',
  'codex-acp',
  'claude-code',
  'claude-acp',
  'claude',
  'opencode',
  'opencode-v2',
  'antigravity-acp',
  'antigravity',
  'agy',
  'kiro',
  'kiro-cli',
]);

const NOOP_AUTH_STATUS_QUERY = () => ({
  data: undefined as
    | undefined
    | {
        loggedIn: boolean;
        authLabel: string | null;
        method: string | null;
        envVarSummary: string;
        managedHomeDir: string | null;
        supportsCliLogin: boolean;
        supportsCliLogout: boolean;
        supportsAuthStatusCheck: boolean;
        caveat?: string;
        details?: string;
      },
  isFetching: false,
  refetch: async () => undefined,
});

const NOOP_LOGOUT_MUTATION = () => ({
  mutate: () => undefined,
  isPending: false,
});

export type PanelMode = 'catalog' | 'detail' | 'create';

const emptyDraft = (): AcpDraft => ({
  name: '',
  command: '',
  args: '',
  env: '',
  profileMode: 'default',
  authLabel: '',
  preserveEnvKeys: [],
});

const sectionBodyStyle = consoleSectionBodyStyle;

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
    profileMode: provider.profileMode ?? 'default',
    authLabel: provider.authLabel ?? '',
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
      void utils.agentRouter.queryAgents.invalidate();
    },
  });

  const updateMutation = trpc.acpRouter.updateAcpProvider.useMutation({
    onSuccess: () => {
      void utils.acpRouter.queryAcpProviders.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
    },
  });

  const deleteMutation = trpc.acpRouter.deleteAcpProvider.useMutation({
    onSuccess: async () => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      await utils.acpRouter.queryAcpRegistry.invalidate();
      await utils.agentRouter.queryAgents.invalidate();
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
      await utils.agentRouter.queryAgents.invalidate();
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

  const useAuthStatusQuery = trpc.acpRouter.checkAcpAuthStatus?.useQuery ?? NOOP_AUTH_STATUS_QUERY;
  const authStatusQuery = useAuthStatusQuery({ id: provider?.id ?? '' }, { enabled: Boolean(provider?.id) && panelMode === 'detail', staleTime: 15_000 });

  const useLogoutMutation = trpc.acpRouter.logoutAcpProvider?.useMutation ?? NOOP_LOGOUT_MUTATION;
  const logoutMutation = useLogoutMutation({
    onSuccess: () => {
      setStatusNotice(uiText('acp.account.signedOutNotice'));
      setFormError(null);
      void authStatusQuery.refetch();
      void utils.acpRouter.queryAcpProviders.invalidate();
    },
    onError: (err: { message?: string }) => setFormError(err.message || uiText('console.could.not.start.cursor.sign.in.a01057')),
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
      profileMode: draft.profileMode,
      authLabel: draft.authLabel.trim() || null,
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

  const installFromRegistry = (registryId: string, options?: { createNewInstance?: boolean; profileMode?: 'default' | 'isolated' | 'auth_overlay' }) => {
    setInstallingRegistryId(registryId);
    setInstallError(null);
    setStatusNotice(null);
    installMutation.mutate({
      registryId,
      ...(options?.createNewInstance ? { createNewInstance: true } : {}),
      ...(options?.profileMode ? { profileMode: options.profileMode } : {}),
    });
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

          <label className={styles.field}>
            <span style={labelTextStyle}>{uiText('account.name.13030d')}</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              placeholder={uiText('components.my.acp.4faa54')}
              style={inputStyle}
            />
          </label>

          <div className={styles.twoColumn}>
            <label className={styles.field}>
              <span style={labelTextStyle}>{uiText('components.command.b03980')}</span>
              <input
                value={draft.command}
                onChange={(event) => setDraft((current) => ({ ...current, command: event.target.value }))}
                placeholder="npx"
                style={inputStyle}
              />
            </label>
            <label className={styles.field}>
              <span style={labelTextStyle}>{uiText('components.arguments.ed343d')}</span>
              <input
                value={draft.args}
                onChange={(event) => setDraft((current) => ({ ...current, args: event.target.value }))}
                placeholder="-y, @meu/acp-server"
                style={inputStyle}
              />
            </label>
          </div>

          <div className={styles.twoColumn}>
            <label className={styles.field}>
              <span style={labelTextStyle}>{uiText('acp.profileMode.label')}</span>
              <select
                value={draft.profileMode}
                onChange={(event) => setDraft((current) => ({ ...current, profileMode: event.target.value as AcpDraft['profileMode'] }))}
                style={inputStyle}
              >
                <option value="default">{uiText('acp.profileMode.default')}</option>
                <option value="isolated">{uiText('acp.profileMode.isolated')}</option>
                <option value="auth_overlay">{uiText('acp.profileMode.authOverlay')}</option>
              </select>
            </label>
            <label className={styles.field}>
              <span style={labelTextStyle}>{uiText('acp.account.label')}</span>
              <input
                value={draft.authLabel}
                onChange={(event) => setDraft((current) => ({ ...current, authLabel: event.target.value }))}
                placeholder={uiText('acp.account.placeholder')}
                style={inputStyle}
              />
            </label>
          </div>

          {provider && authStatusQuery.data ? (
            <div className={styles.field} style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--lk-border)' }}>
              <Inline justify="between" align="center" gap={8} wrap>
                <Inline gap={8} align="center" wrap>
                  <span style={labelTextStyle}>{uiText('acp.account.statusTitle')}</span>
                  <Chip tone={authStatusQuery.data.loggedIn ? 'ok' : 'default'}>
                    {authStatusQuery.data.loggedIn ? uiText('acp.account.signedIn') : uiText('acp.account.signedOut')}
                  </Chip>
                  <code style={{ fontSize: 11 }}>{authStatusQuery.data.envVarSummary}</code>
                  {authStatusQuery.data.authLabel ? <span style={{ fontSize: 12 }}>{authStatusQuery.data.authLabel}</span> : null}
                  {authStatusQuery.data.method ? <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>({authStatusQuery.data.method})</span> : null}
                </Inline>
                <Inline gap={6} align="center">
                  <Button variant="ghost" size="sm" disabled={authStatusQuery.isFetching} onClick={() => void authStatusQuery.refetch()}>
                    {uiText('acp.account.checkStatus')}
                  </Button>
                  {authStatusQuery.data.supportsCliLogout && authStatusQuery.data.loggedIn ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={logoutMutation.isPending || isSaving}
                      onClick={() => logoutMutation.mutate({ id: provider.id })}
                    >
                      {logoutMutation.isPending ? uiText('acp.account.signingOut') : uiText('acp.account.signOut')}
                    </Button>
                  ) : null}
                </Inline>
              </Inline>
              {authStatusQuery.data.managedHomeDir ? (
                <code style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 4, display: 'block', wordBreak: 'break-all' }}>
                  {authStatusQuery.data.managedHomeDir}
                </code>
              ) : null}
              {authStatusQuery.data.caveat ? (
                <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 4, display: 'block' }}>{authStatusQuery.data.caveat}</span>
              ) : null}
            </div>
          ) : null}

          {(provider?.discoveredModels?.length ?? 0) > 0 ? (
            <div className={styles.field}>
              <span style={labelTextStyle}>
                {uiText('acp.discoveredModels.label')} ({provider!.discoveredModels!.length})
              </span>
              <Inline gap={6} wrap>
                {provider!.discoveredModels!.slice(0, 12).map((model) => (
                  <code key={model.slug} style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--lk-border)' }}>
                    {model.name}
                  </code>
                ))}
              </Inline>
            </div>
          ) : null}

          {(provider?.envKeys?.length ?? 0) > 0 ? (
            <fieldset disabled={isSaving} className={styles.envFieldset}>
              <legend>{uiText('qa.acp.env.stored')}</legend>
              <p>{uiText('qa.acp.env.help')}</p>
              {provider!.envKeys!.map((key) => (
                <Inline key={key} as="label" gap={8} align="stretch">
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
                </Inline>
              ))}
            </fieldset>
          ) : null}
          <label className={styles.field}>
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
            <div className={styles.testErrorBox}>
              <button
                type="button"
                onClick={() => setExpandedErrorId((current) => (current === provider.id ? null : provider.id))}
                aria-expanded={expandedErrorId === provider.id}
                className={styles.testErrorToggle}
              >
                <Icon name="ChevR" size="sm" style={{ transform: expandedErrorId === provider.id ? 'rotate(90deg)' : undefined }} />
                {expandedErrorId === provider.id ? uiText('components.hide.log.22820b') : uiText('console.test.failed.view.log.3f12da')}
              </button>
              {expandedErrorId === provider.id ? <pre className={styles.testErrorLog}>{provider.lastTestError}</pre> : null}
            </div>
          ) : null}

          <Inline justify="between" gap={12} wrap align="stretch">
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
            <Inline gap={10} wrap justify="end" align="stretch">
              {provider ? (
                <Button variant="ghost" size="sm" disabled={isTesting || isSaving} onClick={testConnection}>
                  {isTesting ? uiText('components.testing.982c61') : uiText('console.test.connection.c24ce0')}
                </Button>
              ) : null}
              {provider &&
              (authStatusQuery.data?.supportsCliLogin || (provider.registryId && LOGIN_CAPABLE_REGISTRIES.has(provider.registryId.toLowerCase()))) ? (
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
            </Inline>
          </Inline>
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
