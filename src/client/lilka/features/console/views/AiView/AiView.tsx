import { useMemo, useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { type ModelListItem, modelMetadataStatus } from '@/client/lilka/features/console/modelPresentation';
import { trpc } from '@/client/lilka/service';
import { ModelsTab } from '../SettingsView/tabs/ModelsTab';
import { ProvidersTab } from '../SettingsView/tabs/ProvidersTab';
import { BehaviorTab } from './BehaviorTab';

type AiCategory = 'behavior' | 'models' | 'providers' | 'oauth' | 'routing' | 'capabilities' | 'usage';

const AI_CATEGORIES: ContextNavItem[] = [
  { id: 'behavior', label: 'Behavior', icon: 'Settings' },
  { id: 'models', label: 'Models', icon: 'Model' },
  { id: 'providers', label: 'Providers', icon: 'Tool' },
  { id: 'oauth', label: 'OAuth', icon: 'Lock' },
  { id: 'routing', label: 'Routing', icon: 'Split' },
  { id: 'capabilities', label: 'Capabilities', icon: 'Zap' },
  { id: 'usage', label: 'Usage', icon: 'Activity' },
];

export function AiView() {
  const [category, setCategory] = useState<AiCategory>('models');
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);

  return (
    <WorkspaceShell>
      <ContextNav items={AI_CATEGORIES} activeId={category} onSelect={(id) => setCategory(id as AiCategory)} ariaLabel="Categorias AI" />
      <AiExplorer
        category={category}
        selectedModelId={selectedModelId}
        selectedProviderId={selectedProviderId}
        onSelectModel={setSelectedModelId}
        onSelectProvider={setSelectedProviderId}
      />
      <AiContentArea category={category} selectedModelId={selectedModelId} selectedProviderId={selectedProviderId} />
    </WorkspaceShell>
  );
}

// --- Explorer (Column 2) ---

interface AiExplorerProps {
  category: AiCategory;
  selectedModelId: string | null;
  selectedProviderId: string | null;
  onSelectModel: (id: string | null) => void;
  onSelectProvider: (id: string | null) => void;
}

function AiExplorer({ category, selectedModelId, selectedProviderId, onSelectModel, onSelectProvider }: AiExplorerProps) {
  switch (category) {
    case 'behavior':
      return (
        <ResourceExplorer title="Behavior" icon="Settings">
          <div style={{ padding: 12, fontSize: 12, color: 'var(--lk-fg-3)' }}>Configurações de comportamento.</div>
        </ResourceExplorer>
      );
    case 'models':
      return <ModelExplorer selectedId={selectedModelId} onSelect={onSelectModel} />;
    case 'providers':
      return <ProviderExplorer selectedId={selectedProviderId} onSelect={onSelectProvider} />;
    default:
      return (
        <ResourceExplorer title={AI_CATEGORIES.find((c) => c.id === category)?.label ?? category} icon={AI_CATEGORIES.find((c) => c.id === category)?.icon}>
          <div style={{ padding: 12, textAlign: 'center', fontSize: 12, color: 'var(--lk-fg-3)' }}>Em desenvolvimento.</div>
        </ResourceExplorer>
      );
  }
}

function ModelExplorer({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string | null) => void }) {
  const [search, setSearch] = useState('');
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const providersQuery = trpc.providerRouter.queryProviders.useQuery();

  const models = useMemo(() => {
    const raw = (modelsQuery.data ?? []) as unknown as ModelListItem[];
    if (!search.trim()) return raw;
    const term = search.toLowerCase();
    return raw.filter((m) => m.name.toLowerCase().includes(term) || (m.provider?.name ?? '').toLowerCase().includes(term));
  }, [modelsQuery.data, search]);

  if (modelsQuery.isLoading) {
    return (
      <ResourceExplorer title="Models" icon="Model" count={0}>
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      </ResourceExplorer>
    );
  }

  return (
    <ResourceExplorer title="Models" icon="Model" count={models.length} search={search} onSearchChange={setSearch} searchPlaceholder="Buscar modelos...">
      {models.map((model) => {
        const status = modelMetadataStatus(model);
        return (
          <ResourceListItem
            key={model.id}
            id={model.id}
            name={model.name}
            description={model.provider?.name ?? 'Sem provider'}
            isActive={model.id === selectedId}
            onSelect={(id) => onSelect(id)}
            badges={[status === 'pending' ? 'Pendente' : status === 'partial' ? 'Parcial' : ''].filter(Boolean)}
          />
        );
      })}
      {models.length === 0 && (
        <EmptyState
          icon="Model"
          title={search ? 'Nenhum resultado' : 'Nenhum modelo'}
          description={search ? 'Ajuste a busca.' : 'Sincronize seus providers para ver modelos.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

function ProviderExplorer({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string | null) => void }) {
  const [search, setSearch] = useState('');
  const providersQuery = trpc.providerRouter.queryProviders.useQuery();

  const providers = useMemo(() => {
    const raw = providersQuery.data ?? [];
    if (!search.trim()) return raw;
    const term = search.toLowerCase();
    return raw.filter((p) => p.name.toLowerCase().includes(term));
  }, [providersQuery.data, search]);

  if (providersQuery.isLoading) {
    return (
      <ResourceExplorer title="Providers" icon="Tool" count={0}>
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      </ResourceExplorer>
    );
  }

  return (
    <ResourceExplorer title="Providers" icon="Tool" count={providers.length} search={search} onSearchChange={setSearch} searchPlaceholder="Buscar providers...">
      {providers.map((provider) => (
        <ResourceListItem
          key={provider.id}
          id={provider.id}
          name={provider.name}
          description={provider.baseUrl || 'Provider padrão'}
          isActive={provider.id === selectedId}
          onSelect={(id) => onSelect(id)}
          badges={[provider.hasApiKey ? 'Configurado' : 'Sem API key'].filter(Boolean)}
        />
      ))}
      {providers.length === 0 && (
        <EmptyState
          icon="Tool"
          title={search ? 'Nenhum resultado' : 'Nenhum provider'}
          description={search ? 'Ajuste a busca.' : 'Configure um provider para começar.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Content Area (Column 3) ---

interface AiContentAreaProps {
  category: AiCategory;
  selectedModelId: string | null;
  selectedProviderId: string | null;
}

function AiContentArea({ category, selectedModelId, selectedProviderId }: AiContentAreaProps) {
  const categoryConfig = AI_CATEGORIES.find((c) => c.id === category);

  switch (category) {
    case 'behavior':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Behavior']}
          title="Behavior"
          description="Preferências de comportamento da AI e geração automática."
          icon="Settings"
        >
          <BehaviorTab />
        </ContentShell>
      );
    case 'models':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Models']}
          title="Models"
          description="Modelos configurados, sincronizados e suas capacidades."
          icon="Model"
        >
          <ModelsTab />
        </ContentShell>
      );
    case 'providers':
      return (
        <ContentShell breadcrumbs={['Console', 'AI', 'Providers']} title="Providers" description="Providers de AI configurados e sua autenticação." icon="Tool">
          <ProvidersTab />
        </ContentShell>
      );
    default:
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', categoryConfig?.label ?? category]}
          title={categoryConfig?.label ?? category}
          description="Esta seção será disponibilizada em breve."
          icon={categoryConfig?.icon}
        >
          <EmptyState icon="Zap" title="Em desenvolvimento" description={`A seção ${categoryConfig?.label ?? category} está em preparação.`} density="fill" />
        </ContentShell>
      );
  }
}
