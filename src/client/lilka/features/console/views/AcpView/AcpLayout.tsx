import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShellOrFrame } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import {
  ConsoleBackButton,
  ConsoleCatalogGrid,
  type ConsoleCatalogGridItem,
  type ConsoleCatalogGridSection,
} from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { OwnershipChip } from '@/client/lilka/features/console/components/OwnershipChip';
import frame from '@/client/lilka/features/console/consolePageFrame.module.css';
import { consoleCatalogHighlightBadgeStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { type AcpCatalogAgent } from './AcpCatalogGrid';
import { AcpConnectionChip, providerConnectStatus } from './AcpConnectionChip';
import { AcpEditorPanel, type AcpProvider, type PanelMode } from './AcpEditorPanel';

function commandPreview(provider: AcpProvider): string {
  return [provider.command, ...(provider.args ?? [])].filter(Boolean).join(' ') || uiText('console.command.not.configured.d173b8');
}

function distributionLabel(type: AcpCatalogAgent['distributionType']): string {
  switch (type) {
    case 'npx':
      return 'npx';
    case 'binary':
      return uiText('console.binary.0a7aa4');
    case 'path':
      return uiText('components.local.cli.ad892a');
    default:
      return uiText('console.unavailable.e451e5');
  }
}

function toInstalledGridItem(provider: AcpProvider, onOpen: (id: string) => void): ConsoleCatalogGridItem {
  const status = providerConnectStatus(provider);
  const statusLabel =
    status === 'connected'
      ? uiText('components.test.passed.736ca0')
      : status === 'error'
        ? uiText('console.test.error.560065')
        : uiText('console.not.tested.1d9cf3');

  return {
    id: provider.id,
    name: provider.name,
    description: commandPreview(provider),
    meta: provider.installedVersion ? `v${provider.installedVersion}` : undefined,
    icon: 'Model',
    searchableText: commandPreview(provider),
    badges: (
      <>
        <Chip tone={status === 'connected' ? 'ok' : status === 'error' ? 'default' : 'default'}>{statusLabel}</Chip>
        {provider.registryId ? <Chip>Registry</Chip> : null}
      </>
    ),
    footer: (
      <Button variant="ghost" size="sm" rightIcon={<Icon name="ChevR" size="sm" />} onClick={() => onOpen(provider.id)}>
        {uiText('memories.open.bf763d')}
      </Button>
    ),
  };
}

function toRegistryGridItem(agent: AcpCatalogAgent, installingId: string | null, onInstall: (registryId: string) => void): ConsoleCatalogGridItem {
  const unsupported = agent.distributionType === 'unsupported';
  const busy = installingId === agent.id;

  return {
    id: `registry:${agent.id}`,
    name: agent.name,
    description: unsupported ? uiText('console.this.agent.has.no.supported.distribution.for.this.platform.eb12bf') : agent.description,
    meta: `v${agent.version} · ${distributionLabel(agent.distributionType)}`,
    searchableText: agent.id,
    iconNode: (
      <div className="lk-acp-brand-icon" aria-hidden="true">
        {agent.icon ? <img src={agent.icon} alt="" /> : <Icon name="Model" size="sm" />}
      </div>
    ),
    badges: agent.featured ? <span style={consoleCatalogHighlightBadgeStyle}>{uiText('components.highlight.c8ddc1')}</span> : null,
    footer: (
      <Button
        variant="primary"
        size="sm"
        disabled={unsupported || busy}
        title={unsupported ? uiText('console.this.agent.has.no.supported.distribution.for.this.platform.eb12bf') : undefined}
        onClick={() => onInstall(agent.id)}
      >
        {busy ? uiText('components.installing.199bac') : uiText('components.install.ccb19c')}
      </Button>
    ),
  };
}

export function AcpLayout({ embedded = false }: { embedded?: boolean } = {}) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelMode, setPanelMode] = useState<PanelMode>('detail');
  const [installingRegistryId, setInstallingRegistryId] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const utils = trpc.useUtils();
  const providersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const registryQuery = trpc.acpRouter.queryAcpRegistry.useQuery();
  const providers = (providersQuery.data ?? []) as unknown as AcpProvider[];
  const registryAgents = (registryQuery.data?.agents ?? []) as AcpCatalogAgent[];

  const installMutation = trpc.acpRouter.installFromRegistry.useMutation({
    onSuccess: async (result) => {
      await utils.acpRouter.queryAcpProviders.invalidate();
      await utils.acpRouter.queryAcpRegistry.invalidate();
      const installed = result as unknown as AcpProvider;
      if (installed.lastTestStatus === 'ok') {
        setStatusNotice(uiText('console.provider.installed.and.connection.test.passed.e8298e', { value0: installed.name }));
        setInstallError(null);
      } else {
        setInstallError(installed.lastTestError ?? null);
        setStatusNotice(uiText('console.provider.installed.but.connection.test.failed.7cf3ec', { value0: installed.name }));
      }
    },
    onError: (err) => setInstallError(err.message || uiText('console.could.not.install.the.acp.agent.39e8d5')),
    onSettled: () => setInstallingRegistryId(null),
  });

  useEffect(() => {
    if (searchParams.get('install') === '1') {
      setPanelMode('detail');
      setSelectedId(null);
      const next = new URLSearchParams(searchParams);
      next.delete('install');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const installedProviders = providers;

  // Registry agents that have not been configured yet, appended after the
  // configured providers in the merged view.
  const unconfiguredRegistryAgents = useMemo(() => registryAgents.filter((agent) => !agent.installedProviderId), [registryAgents]);

  const selected = useMemo(() => providers.find((p) => p.id === selectedId) ?? null, [providers, selectedId]);
  const connectedCount = useMemo(() => installedProviders.filter((p) => providerConnectStatus(p) === 'connected').length, [installedProviders]);

  const openCreate = () => {
    setSelectedId(null);
    setPanelMode('create');
  };

  const installFromRegistry = useCallback(
    (registryId: string) => {
      setInstallingRegistryId(registryId);
      setInstallError(null);
      setStatusNotice(null);
      installMutation.mutate({ registryId });
    },
    [installMutation],
  );

  const handleCreated = (id: string) => {
    if (id) {
      setSelectedId(id);
      setPanelMode('detail');
    } else {
      setSelectedId(null);
      setPanelMode('create');
    }
  };

  const openProvider = useCallback((id: string) => {
    setSelectedId(id);
    setPanelMode('detail');
  }, []);

  const sections = useMemo(() => {
    const result: ConsoleCatalogGridSection[] = [];
    if (installedProviders.length > 0) {
      result.push({
        title: uiText('components.configured.providers.4eee73'),
        items: installedProviders.map((provider) => toInstalledGridItem(provider, openProvider)),
      });
    }
    if (unconfiguredRegistryAgents.length > 0) {
      result.push({
        title: uiText('components.acp.registry.d5ffa0'),
        items: unconfiguredRegistryAgents.map((agent) => toRegistryGridItem(agent, installingRegistryId, installFromRegistry)),
      });
    }
    return result;
  }, [installedProviders, unconfiguredRegistryAgents, installingRegistryId, installFromRegistry, openProvider]);

  if (panelMode === 'create') {
    return (
      <WorkspaceShellOrFrame embedded={embedded}>
        <ContentShell
          breadcrumbs={['Console', 'ACP', uiText('console.new.provider.ea5c07')]}
          title={uiText('console.new.acp.provider.76edad')}
          description={uiText('console.configure.the.process.name.command.and.arguments.6034e3')}
          icon="Model"
          headerActions={
            <ConsoleBackButton
              onClick={() => {
                setPanelMode('detail');
                setSelectedId(null);
              }}
            />
          }
        >
          <AcpEditorPanel
            provider={null}
            panelMode="create"
            onCreated={handleCreated}
            onDeleted={() => setSelectedId(null)}
            onOpenCatalog={() => setPanelMode('detail')}
          />
        </ContentShell>
      </WorkspaceShellOrFrame>
    );
  }

  if (selected) {
    return (
      <WorkspaceShellOrFrame embedded={embedded}>
        <ContentShell
          breadcrumbs={['Console', 'ACP', selected.name]}
          title={selected.name}
          description={`${commandPreview(selected)}${selected.installedVersion ? ` · v${selected.installedVersion}` : ''}`}
          icon="Model"
          headerActions={
            <>
              <ConsoleBackButton onClick={() => setSelectedId(null)} />
              <AcpConnectionChip status={providerConnectStatus(selected)} />
            </>
          }
        >
          <AcpEditorPanel
            provider={selected}
            panelMode="detail"
            onCreated={handleCreated}
            onDeleted={() => setSelectedId(null)}
            onOpenCatalog={() => setSelectedId(null)}
          />
        </ContentShell>
      </WorkspaceShellOrFrame>
    );
  }

  const isLoading = providersQuery.isLoading || registryQuery.isLoading;
  const errorMessage =
    installError ??
    (providersQuery.isError
      ? uiText('console.could.not.load.acp.providers.5697e7')
      : registryQuery.isError
        ? uiText('console.could.not.load.the.acp.catalog.80ad4f')
        : null);
  const showEmptyState =
    installedProviders.length === 0 && unconfiguredRegistryAgents.length === 0 && !isLoading && !providersQuery.isError && !registryQuery.isError;

  return (
    <WorkspaceShellOrFrame embedded={embedded}>
      <ContentShell
        breadcrumbs={['Console', 'ACP', uiText('components.configured.949a53')]}
        title={uiText('components.configured.providers.4eee73')}
        description={uiText('components.manage.agent.communication.protocol.providers.6f3770')}
        icon="Model"
        constrainWidth={false}
        hideHeader={embedded}
        headerActions={embedded ? undefined : <OwnershipChip owner="runtime" />}
      >
        <div className={frame.page}>
          <section className={frame.kpiGrid3} aria-label={uiText('components.configured.providers.4eee73')}>
            <div className={frame.kpiCard}>
              <div className={frame.kpiLabelRow}>
                <span className={frame.kpiLabel}>{uiText('console.acp.kpi.configured')}</span>
              </div>
              <span className={frame.kpiValue}>{installedProviders.length}</span>
            </div>
            <div className={frame.kpiCard}>
              <div className={frame.kpiLabelRow}>
                <span className={frame.kpiDotOk} aria-hidden="true" />
                <span className={frame.kpiLabel}>{uiText('console.acp.kpi.connected')}</span>
              </div>
              <span className={frame.kpiValue}>{connectedCount}</span>
            </div>
            <div className={frame.kpiCard}>
              <div className={frame.kpiLabelRow}>
                <span className={frame.kpiLabel}>{uiText('console.acp.kpi.registry')}</span>
              </div>
              <span className={frame.kpiValue}>{unconfiguredRegistryAgents.length}</span>
            </div>
          </section>

          {statusNotice && (
            <InlineStatus tone="success" compact>
              {statusNotice}
            </InlineStatus>
          )}
          {showEmptyState ? (
            <EmptyState
              icon="Model"
              title={uiText('components.configure.an.acp.provider.0dfc8b')}
              description={uiText('console.choose.an.agent.from.the.official.registry.claude.codex.0f91d2')}
              density="fill"
              actions={[{ label: uiText('console.custom.agent.8cff71'), variant: 'primary', onClick: openCreate }]}
            />
          ) : (
            <ConsoleCatalogGrid
              sections={sections}
              searchValue={search}
              onSearchChange={setSearch}
              isLoading={isLoading}
              errorMessage={errorMessage}
              emptyTitle={uiText('console.no.providers.7637dc')}
              emptyDescription={uiText('console.install.an.agent.from.the.catalog.or.create.a.310861')}
              searchPlaceholder={uiText('console.search.acp.1fdc77')}
              ariaLabel={uiText('components.configured.acp.providers.86ea57')}
              toolbar={
                <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={openCreate}>
                  {uiText('console.new.provider.ea5c07')}
                </Button>
              }
            />
          )}
        </div>
      </ContentShell>
    </WorkspaceShellOrFrame>
  );
}
