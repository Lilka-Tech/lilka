import { Cpu } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { AcpConnectionChip, providerConnectStatus } from './AcpConnectionChip';
import { AcpEditorPanel, type AcpProvider, type PanelMode } from './AcpEditorPanel';

type AcpCategory = 'installed' | 'registry' | 'providers' | 'disconnected';

const ACP_CATEGORIES: ContextNavItem[] = [
  { id: 'installed', label: 'Instalados', icon: 'Check' },
  { id: 'registry', label: 'Registry', icon: 'Globe' },
  { id: 'providers', label: 'Providers', icon: 'Tool' },
  { id: 'disconnected', label: 'Desconectados', icon: 'X' },
];

function commandPreview(provider: AcpProvider): string {
  return [provider.command, ...(provider.args ?? [])].filter(Boolean).join(' ') || 'Comando não configurado';
}

export function AcpLayout() {
  const [category, setCategory] = useState<AcpCategory>('installed');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelMode, setPanelMode] = useState<PanelMode>('detail');
  const [searchParams, setSearchParams] = useSearchParams();

  const providersQuery = trpc.acpRouter.queryAcpProviders.useQuery();
  const providers = (providersQuery.data ?? []) as unknown as AcpProvider[];

  // Handle ?install=1 query param
  useEffect(() => {
    if (searchParams.get('install') === '1') {
      setPanelMode('catalog');
      setCategory('registry');
      const next = new URLSearchParams(searchParams);
      next.delete('install');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Auto-select first provider if nothing is selected
  useEffect(() => {
    if (selectedId || panelMode === 'create' || panelMode === 'catalog') return;
    const first = providers[0];
    if (first) setSelectedId(first.id);
  }, [panelMode, selectedId, providers]);

  const categoryCounts = useMemo(() => {
    const installed = providers.filter((p) => p.registryId).length;
    const disconnected = providers.filter((p) => p.lastTestStatus === 'error').length;
    return {
      installed,
      registry: 0,
      providers: providers.length,
      disconnected,
    } as Record<AcpCategory, number>;
  }, [providers]);

  const categoriesWithCounts = useMemo(() => ACP_CATEGORIES.map((c) => ({ ...c, count: categoryCounts[c.id as AcpCategory] })), [categoryCounts]);

  const handleCategorySelect = (id: string) => {
    setCategory(id as AcpCategory);
    if (id === 'registry') {
      setPanelMode('catalog');
      setSelectedId(null);
    }
  };

  return (
    <WorkspaceShell>
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={handleCategorySelect} ariaLabel="Categorias ACP" />
      <AcpExplorer
        providers={providers}
        category={category}
        selectedId={selectedId}
        isLoading={providersQuery.isLoading}
        isError={providersQuery.isError}
        onSelect={(id) => {
          setSelectedId(id);
          setPanelMode('detail');
        }}
        onCreate={() => {
          setSelectedId(null);
          setPanelMode('create');
        }}
        onOpenCatalog={() => {
          setSelectedId(null);
          setPanelMode('catalog');
          setCategory('registry');
        }}
      />
      <AcpContentArea
        providers={providers}
        selectedId={selectedId}
        panelMode={panelMode}
        onCreated={(id) => {
          if (id) {
            setSelectedId(id);
            setPanelMode('detail');
            setCategory('installed');
          } else {
            // Custom agent requested from catalog
            setSelectedId(null);
            setPanelMode('create');
          }
        }}
        onDeleted={() => {
          setSelectedId(null);
          setPanelMode('detail');
        }}
        onOpenCatalog={() => {
          setSelectedId(null);
          setPanelMode('catalog');
          setCategory('registry');
        }}
        onCreate={() => {
          setSelectedId(null);
          setPanelMode('create');
        }}
      />
    </WorkspaceShell>
  );
}

// --- Explorer ---

interface AcpExplorerProps {
  providers: AcpProvider[];
  category: AcpCategory;
  selectedId: string | null;
  isLoading: boolean;
  isError: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onOpenCatalog: () => void;
}

function AcpExplorer({ providers, category, selectedId, isLoading, isError, onSelect, onCreate, onOpenCatalog }: AcpExplorerProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    let list = providers;
    if (category === 'installed') list = providers.filter((p) => p.registryId);
    else if (category === 'disconnected') list = providers.filter((p) => p.lastTestStatus === 'error');
    // 'providers' shows all, 'registry' shows all (catalog is in content area)

    if (!search.trim()) return list;
    const term = search.toLowerCase();
    return list.filter((p) => `${p.name} ${commandPreview(p)}`.toLowerCase().includes(term));
  }, [providers, category, search]);

  return (
    <ResourceExplorer
      title="Provedores"
      icon="Model"
      count={filtered.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar ACP..."
      onCreateClick={onCreate}
      createLabel="Novo provedor ACP"
      headerActions={
        <button
          type="button"
          onClick={onOpenCatalog}
          aria-label="Abrir catálogo ACP"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 26,
            height: 26,
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            borderRadius: 4,
            color: 'var(--lk-fg-3)',
          }}
        >
          <span style={{ fontSize: 14 }}>📦</span>
        </button>
      }
    >
      {isLoading && (
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      )}
      {isError && <EmptyState icon="X" title="Erro" description="Falha ao carregar provedores ACP." density="panel" tone="error" />}
      {!isLoading &&
        !isError &&
        filtered.map((provider) => {
          const status = providerConnectStatus(provider);
          const statusLabel = status === 'connected' ? 'Conectado' : status === 'error' ? 'Erro' : 'Não testado';
          return (
            <ResourceListItem
              key={provider.id}
              id={provider.id}
              name={provider.name}
              description={`${commandPreview(provider)}${provider.installedVersion ? ` · v${provider.installedVersion}` : ''}`}
              isActive={provider.id === selectedId}
              onSelect={onSelect}
              icon="Model"
              badges={[statusLabel, provider.registryId ? 'Registry' : ''].filter(Boolean)}
            />
          );
        })}
      {!isLoading && !isError && filtered.length === 0 && (
        <EmptyState
          icon="Model"
          title={search ? 'Nenhum resultado' : 'Nenhum provedor'}
          description={search ? 'Ajuste a busca.' : 'Instale um agente do catálogo ou crie um provedor personalizado.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Content Area ---

interface AcpContentAreaProps {
  providers: AcpProvider[];
  selectedId: string | null;
  panelMode: PanelMode;
  onCreated: (id: string) => void;
  onDeleted: () => void;
  onOpenCatalog: () => void;
  onCreate: () => void;
}

function AcpContentArea({ providers, selectedId, panelMode, onCreated, onDeleted, onOpenCatalog, onCreate }: AcpContentAreaProps) {
  const selected = useMemo(() => providers.find((p) => p.id === selectedId) ?? null, [providers, selectedId]);

  if (panelMode === 'catalog') {
    return (
      <ContentShell
        breadcrumbs={['Console', 'ACP', 'Catálogo']}
        title="Catálogo ACP"
        description="Instale agentes ACP do registry oficial ou configure um provedor personalizado."
        icon="Model"
      >
        <AcpEditorPanel provider={null} panelMode="catalog" onCreated={onCreated} onDeleted={onDeleted} onOpenCatalog={onOpenCatalog} />
      </ContentShell>
    );
  }

  if (panelMode === 'create') {
    return (
      <ContentShell
        breadcrumbs={['Console', 'ACP', 'Novo provedor']}
        title="Novo provedor ACP"
        description="Configure nome, comando e argumentos do processo."
        icon="Model"
      >
        <AcpEditorPanel provider={null} panelMode="create" onCreated={onCreated} onDeleted={onDeleted} onOpenCatalog={onOpenCatalog} />
      </ContentShell>
    );
  }

  if (!selected) {
    return (
      <ContentShell breadcrumbs={['Console', 'ACP']} title="ACP Providers" description="Gerencie provedores Agent Communication Protocol." icon="Model">
        <EmptyState
          icon={Cpu}
          title="Instale um agente ACP"
          description="Escolha um agente do registry oficial (Claude, Codex, Kiro, Cursor...) ou configure um provedor personalizado."
          density="fill"
          actions={[
            { label: 'Abrir catálogo', variant: 'primary', onClick: onOpenCatalog },
            { label: 'Agente personalizado', variant: 'secondary', onClick: onCreate },
          ]}
        />
      </ContentShell>
    );
  }

  return (
    <ContentShell
      breadcrumbs={['Console', 'ACP', selected.name]}
      title={selected.name}
      description={`${commandPreview(selected)}${selected.installedVersion ? ` · v${selected.installedVersion}` : ''}`}
      icon="Model"
      headerActions={<AcpConnectionChip status={providerConnectStatus(selected)} />}
    >
      <AcpEditorPanel provider={selected} panelMode="detail" onCreated={onCreated} onDeleted={onDeleted} onOpenCatalog={onOpenCatalog} />
    </ContentShell>
  );
}
