import { Cpu } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { ConsoleBackButton, ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { AcpConnectionChip, providerConnectStatus } from './AcpConnectionChip';
import { AcpEditorPanel, type AcpProvider, type PanelMode } from './AcpEditorPanel';
import { AcpRegistryBindingsManager } from './AcpRegistryBindingsManager';

type AcpCategory = 'installed' | 'registry';

const ACP_CATEGORIES: ContextNavItem[] = [
  { id: 'installed', label: uiText('components.configured.949a53'), icon: 'Check' },
  { id: 'registry', label: 'Registry', icon: 'Web' },
];

function commandPreview(provider: AcpProvider): string {
  return [provider.command, ...(provider.args ?? [])].filter(Boolean).join(' ') || uiText('console.command.not.configured.d173b8');
}

function toInstalledGridItem(provider: AcpProvider): ConsoleCatalogGridItem {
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
  };
}

export function AcpLayout() {
  const [category, setCategory] = useState<AcpCategory>('installed');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelMode, setPanelMode] = useState<PanelMode>('detail');
  const [searchParams, setSearchParams] = useSearchParams();

  const providersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const providers = (providersQuery.data ?? []) as unknown as AcpProvider[];

  useEffect(() => {
    if (searchParams.get('install') === '1') {
      setPanelMode('catalog');
      setCategory('registry');
      const next = new URLSearchParams(searchParams);
      next.delete('install');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const installedProviders = providers;

  const categoryCounts = useMemo(
    () =>
      ({
        installed: installedProviders.length,
        registry: 0,
      }) as Record<AcpCategory, number>,
    [installedProviders],
  );

  const categoriesWithCounts = useMemo(() => ACP_CATEGORIES.map((c) => ({ ...c, count: categoryCounts[c.id as AcpCategory] })), [categoryCounts]);

  const handleCategorySelect = (id: string) => {
    setCategory(id as AcpCategory);
    setSelectedId(null);
    if (id === 'registry') {
      setPanelMode('catalog');
    } else {
      setPanelMode('detail');
    }
  };

  const selected = useMemo(() => providers.find((p) => p.id === selectedId) ?? null, [providers, selectedId]);
  const installedGridItems = useMemo(() => installedProviders.map(toInstalledGridItem), [installedProviders]);

  const openCatalog = () => {
    setSelectedId(null);
    setPanelMode('catalog');
    setCategory('registry');
  };

  const openCreate = () => {
    setSelectedId(null);
    setPanelMode('create');
  };

  const handleCreated = (id: string) => {
    if (id) {
      setSelectedId(id);
      setPanelMode('detail');
      setCategory('installed');
    } else {
      setSelectedId(null);
      setPanelMode('create');
    }
  };

  if (panelMode === 'catalog' || category === 'registry') {
    return (
      <WorkspaceShell>
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel={uiText('components.acp.categories.2c4c5b')} />
        <ContentShell
          breadcrumbs={['Console', 'ACP', uiText('console.catalog.d92b81')]}
          title={uiText('console.acp.catalog.12389a')}
          description={uiText('console.install.acp.agents.from.the.official.registry.or.configure.b4ac68')}
          icon="Model"
        >
          <AcpEditorPanel provider={null} panelMode="catalog" onCreated={handleCreated} onDeleted={() => setSelectedId(null)} onOpenCatalog={openCatalog} />
        </ContentShell>
      </WorkspaceShell>
    );
  }

  if (panelMode === 'create') {
    return (
      <WorkspaceShell>
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel={uiText('components.acp.categories.2c4c5b')} />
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
          <AcpEditorPanel provider={null} panelMode="create" onCreated={handleCreated} onDeleted={() => setSelectedId(null)} onOpenCatalog={openCatalog} />
        </ContentShell>
      </WorkspaceShell>
    );
  }

  if (selected) {
    return (
      <WorkspaceShell>
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel={uiText('components.acp.categories.2c4c5b')} />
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
          <AcpEditorPanel provider={selected} panelMode="detail" onCreated={handleCreated} onDeleted={() => setSelectedId(null)} onOpenCatalog={openCatalog} />
        </ContentShell>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel={uiText('components.acp.categories.2c4c5b')} />
      <ContentShell
        breadcrumbs={['Console', 'ACP', uiText('components.configured.949a53')]}
        title={uiText('components.configured.providers.4eee73')}
        description={uiText('components.manage.agent.communication.protocol.providers.6f3770')}
        icon="Model"
      >
        {installedProviders.length === 0 && !providersQuery.isLoading && !providersQuery.isError ? (
          <EmptyState
            icon={Cpu}
            title={uiText('components.configure.an.acp.provider.0dfc8b')}
            description={uiText('console.choose.an.agent.from.the.official.registry.claude.codex.0f91d2')}
            density="fill"
            actions={[
              { label: uiText('console.open.catalog.6ea157'), variant: 'primary', onClick: openCatalog },
              { label: uiText('console.custom.agent.8cff71'), variant: 'secondary', onClick: openCreate },
            ]}
          />
        ) : (
          <ConsoleCatalogGrid
            items={installedGridItems}
            isLoading={providersQuery.isLoading}
            errorMessage={providersQuery.isError ? uiText('console.could.not.load.acp.providers.5697e7') : null}
            emptyTitle={uiText('console.no.providers.7637dc')}
            emptyDescription={uiText('console.install.an.agent.from.the.catalog.or.create.a.310861')}
            searchPlaceholder={uiText('console.search.acp.1fdc77')}
            onItemClick={setSelectedId}
            ariaLabel={uiText('components.configured.acp.providers.86ea57')}
            toolbar={
              <>
                <Button variant="ghost" size="sm" onClick={openCatalog} leftIcon={<Icon name="Web" size="sm" />}>
                  {uiText('console.catalog.d92b81')}
                </Button>
                <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={openCreate}>
                  {uiText('console.new.provider.ea5c07')}
                </Button>
              </>
            }
          />
        )}
        <div style={{ marginTop: 20, borderTop: '1px solid var(--lk-border)', paddingTop: 16 }}>
          <AcpRegistryBindingsManager />
        </div>
      </ContentShell>
    </WorkspaceShell>
  );
}
