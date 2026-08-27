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
import { trpc } from '@/client/lilka/service';
import { AcpConnectionChip, providerConnectStatus } from './AcpConnectionChip';
import { AcpEditorPanel, type AcpProvider, type PanelMode } from './AcpEditorPanel';

type AcpCategory = 'installed' | 'registry';

const ACP_CATEGORIES: ContextNavItem[] = [
  { id: 'installed', label: 'Instalados', icon: 'Check' },
  { id: 'registry', label: 'Registry', icon: 'Web' },
];

function commandPreview(provider: AcpProvider): string {
  return [provider.command, ...(provider.args ?? [])].filter(Boolean).join(' ') || 'Comando não configurado';
}

function toInstalledGridItem(provider: AcpProvider): ConsoleCatalogGridItem {
  const status = providerConnectStatus(provider);
  const statusLabel = status === 'connected' ? 'Conectado' : status === 'error' ? 'Erro' : 'Não testado';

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

  const installedProviders = useMemo(() => providers.filter((p) => p.registryId), [providers]);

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
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel="Categorias ACP" />
        <ContentShell
          breadcrumbs={['Console', 'ACP', 'Catálogo']}
          title="Catálogo ACP"
          description="Instale agentes ACP do registry oficial ou configure um provedor personalizado."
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
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel="Categorias ACP" />
        <ContentShell
          breadcrumbs={['Console', 'ACP', 'Novo provedor']}
          title="Novo provedor ACP"
          description="Configure nome, comando e argumentos do processo."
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
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel="Categorias ACP" />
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
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel="Categorias ACP" />
      <ContentShell
        breadcrumbs={['Console', 'ACP', 'Instalados']}
        title="Provedores instalados"
        description="Gerencie provedores Agent Communication Protocol."
        icon="Model"
      >
        {installedProviders.length === 0 && !providersQuery.isLoading && !providersQuery.isError ? (
          <EmptyState
            icon={Cpu}
            title="Instale um agente ACP"
            description="Escolha um agente do registry oficial (Claude, Codex, Kiro, Cursor...) ou configure um provedor personalizado."
            density="fill"
            actions={[
              { label: 'Abrir catálogo', variant: 'primary', onClick: openCatalog },
              { label: 'Agente personalizado', variant: 'secondary', onClick: openCreate },
            ]}
          />
        ) : (
          <ConsoleCatalogGrid
            items={installedGridItems}
            isLoading={providersQuery.isLoading}
            errorMessage={providersQuery.isError ? 'Falha ao carregar provedores ACP.' : null}
            emptyTitle="Nenhum provedor"
            emptyDescription="Instale um agente do catálogo ou crie um provedor personalizado."
            searchPlaceholder="Buscar ACP..."
            onItemClick={setSelectedId}
            ariaLabel="Provedores ACP instalados"
            toolbar={
              <>
                <Button variant="ghost" size="sm" onClick={openCatalog} leftIcon={<Icon name="Web" size="sm" />}>
                  Catálogo
                </Button>
                <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={openCreate}>
                  Novo provedor
                </Button>
              </>
            }
          />
        )}
      </ContentShell>
    </WorkspaceShell>
  );
}
