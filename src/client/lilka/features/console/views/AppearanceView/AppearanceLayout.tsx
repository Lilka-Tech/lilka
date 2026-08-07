import { useMemo, useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { IconThemeManager, ThemeManager } from './AppearanceView';
import { sourceLabel } from './appearanceView.mappers';
import { BackgroundManager } from './BackgroundManager';
import { useAppearanceIcons } from './useAppearanceIcons';
import { useAppearanceThemes } from './useAppearanceThemes';

// --- Category definitions ---

type AppearanceCategoryId = 'themes' | 'icons' | 'tokens' | 'backgrounds' | 'presets';

const APPEARANCE_CATEGORIES: ContextNavItem[] = [
  { id: 'themes', label: 'Temas', icon: 'Settings' },
  { id: 'icons', label: 'Ícones', icon: 'Image' },
  { id: 'tokens', label: 'Tokens', icon: 'Code' },
  { id: 'backgrounds', label: 'Backgrounds', icon: 'Layers' },
  { id: 'presets', label: 'Presets', icon: 'Grid' },
];

// --- Layout ---

export function AppearanceLayout() {
  const [category, setCategory] = useState<AppearanceCategoryId>('themes');
  const [selectedThemeId, setSelectedThemeId] = useState<string | null>(null);

  return (
    <WorkspaceShell>
      <ContextNav
        items={APPEARANCE_CATEGORIES}
        activeId={category}
        onSelect={(id) => {
          setCategory(id as AppearanceCategoryId);
          setSelectedThemeId(null);
        }}
        ariaLabel="Categorias de aparência"
      />
      {category === 'themes' && <ThemeExplorer selectedId={selectedThemeId} onSelect={setSelectedThemeId} />}
      {category === 'icons' && <IconExplorer />}
      {category !== 'themes' && category !== 'icons' && category !== 'backgrounds' && <PlaceholderExplorer category={category} />}
      <AppearanceContentArea category={category} selectedThemeId={selectedThemeId} />
    </WorkspaceShell>
  );
}

// --- Theme Explorer (Column 2) ---

function ThemeExplorer({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string | null) => void }) {
  const { availableThemes, activeThemeId, isLoading } = useAppearanceThemes();
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    if (!search.trim()) return availableThemes;
    const term = search.toLowerCase();
    return availableThemes.filter((t) => t.label.toLowerCase().includes(term));
  }, [availableThemes, search]);

  return (
    <ResourceExplorer
      title="Temas"
      icon="Settings"
      count={filtered.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar tema..."
      createLabel="Novo tema"
      onCreateClick={() => onSelect(null)}
    >
      {isLoading && <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando temas...</div>}
      {!isLoading && filtered.length === 0 && (
        <EmptyState
          icon="Settings"
          title={search ? 'Nenhum resultado' : 'Nenhum tema instalado'}
          description={search ? 'Ajuste a busca.' : 'Salve um tema no editor para começar.'}
          density="panel"
        />
      )}
      {!isLoading &&
        filtered.map((theme) => (
          <ResourceListItem
            key={theme.id}
            id={theme.id}
            name={theme.label}
            description={sourceLabel(theme.sourceExtensionId)}
            isActive={theme.id === (selectedId ?? activeThemeId)}
            onSelect={(id) => onSelect(id)}
            badges={theme.id === activeThemeId ? ['Ativo'] : undefined}
          />
        ))}
    </ResourceExplorer>
  );
}

// --- Icon Explorer (Column 2) ---

function IconExplorer() {
  const { availableIconThemes, activeIconThemeId, isLoading } = useAppearanceIcons();
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    if (!search.trim()) return availableIconThemes;
    const term = search.toLowerCase();
    return availableIconThemes.filter((t) => t.label.toLowerCase().includes(term));
  }, [availableIconThemes, search]);

  return (
    <ResourceExplorer title="Ícones" icon="Image" count={filtered.length} search={search} onSearchChange={setSearch} searchPlaceholder="Buscar ícones...">
      {isLoading && <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--lk-fg-3)' }}>Carregando ícones...</div>}
      {!isLoading && filtered.length === 0 && (
        <EmptyState
          icon="Image"
          title={search ? 'Nenhum resultado' : 'Nenhum tema de ícones'}
          description={search ? 'Ajuste a busca.' : 'Instale um pacote de ícones para começar.'}
          density="panel"
        />
      )}
      {!isLoading &&
        filtered.map((theme) => (
          <ResourceListItem
            key={theme.id}
            id={theme.id}
            name={theme.label}
            description={sourceLabel(theme.sourceExtensionId)}
            isActive={theme.id === activeIconThemeId}
            onSelect={() => {}}
            badges={theme.id === activeIconThemeId ? ['Ativo'] : undefined}
          />
        ))}
    </ResourceExplorer>
  );
}

// --- Placeholder Explorer for future categories ---

function PlaceholderExplorer({ category }: { category: AppearanceCategoryId }) {
  const label = APPEARANCE_CATEGORIES.find((c) => c.id === category)?.label ?? category;
  return (
    <ResourceExplorer title={label} icon="Layers" count={0} searchPlaceholder={`Buscar ${label.toLowerCase()}...`}>
      <EmptyState icon="Layers" title="Em breve" description={`A seção ${label} será implementada em uma versão futura.`} density="panel" />
    </ResourceExplorer>
  );
}

// --- Content Area (Column 3) ---

function AppearanceContentArea({ category, selectedThemeId }: { category: AppearanceCategoryId; selectedThemeId: string | null }) {
  const { availableThemes } = useAppearanceThemes();
  const selectedTheme = useMemo(() => (selectedThemeId ? availableThemes.find((t) => t.id === selectedThemeId) : null), [availableThemes, selectedThemeId]);

  if (category === 'themes') {
    return (
      <ContentShell
        breadcrumbs={['Console', 'Appearance', selectedTheme?.label ?? 'Temas']}
        title={selectedTheme?.label ?? 'Temas'}
        description="Gerencie temas de cor e crie novos temas personalizados."
        icon="Settings"
        constrainWidth
      >
        <ThemeManager />
      </ContentShell>
    );
  }

  if (category === 'icons') {
    return (
      <ContentShell
        breadcrumbs={['Console', 'Appearance', 'Ícones']}
        title="Ícones"
        description="Gerencie pacotes de ícones para Code e Cowork."
        icon="Image"
        constrainWidth
      >
        <IconThemeManager />
      </ContentShell>
    );
  }

  if (category === 'backgrounds') {
    return (
      <ContentShell
        breadcrumbs={['Console', 'Appearance', 'Backgrounds']}
        title="Backgrounds"
        description="Escolha ou crie uma textura discreta para a área de trabalho."
        icon="Layers"
        constrainWidth
      >
        <BackgroundManager />
      </ContentShell>
    );
  }

  const categoryLabel = APPEARANCE_CATEGORIES.find((c) => c.id === category)?.label ?? category;
  return (
    <ContentShell
      breadcrumbs={['Console', 'Appearance', categoryLabel]}
      title={categoryLabel}
      description={`Configurações de ${categoryLabel.toLowerCase()} serão adicionadas em breve.`}
      icon="Layers"
    >
      <EmptyState icon="Layers" title="Em breve" description={`A seção ${categoryLabel} está planejada para uma versão futura.`} density="fill" />
    </ContentShell>
  );
}
