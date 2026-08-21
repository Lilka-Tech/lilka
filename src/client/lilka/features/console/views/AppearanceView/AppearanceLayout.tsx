import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { IconThemeManager, ThemeManager } from './AppearanceView';
import { BackgroundManager } from './BackgroundManager';

// --- Category definitions ---

type AppearanceCategoryId = 'themes' | 'icons' | 'backgrounds';

const APPEARANCE_CATEGORIES: ContextNavItem[] = [
  { id: 'themes', label: 'Temas', icon: 'Settings' },
  { id: 'icons', label: 'Ícones', icon: 'Image' },
  { id: 'backgrounds', label: 'Backgrounds', icon: 'Layers' },
];

// --- Layout ---

export function AppearanceLayout() {
  const [category, setCategory] = useState<AppearanceCategoryId>('themes');

  return (
    <WorkspaceShell>
      <ContextNav
        items={APPEARANCE_CATEGORIES}
        activeId={category}
        onSelect={(id) => setCategory(id as AppearanceCategoryId)}
        ariaLabel="Categorias de aparência"
      />
      <AppearanceContentArea category={category} />
    </WorkspaceShell>
  );
}

// --- Content Area ---

function AppearanceContentArea({ category }: { category: AppearanceCategoryId }) {
  if (category === 'themes') {
    return (
      <ContentShell
        breadcrumbs={['Console', 'Appearance', 'Temas']}
        title="Temas"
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

  return null;
}
