import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { t as uiText } from '@/client/lilka/i18n';
import { IconThemeManager, ThemeManager } from './AppearanceView';
import { BackgroundManager } from './BackgroundManager';

// --- Category definitions ---

type AppearanceCategoryId = 'themes' | 'icons' | 'backgrounds';

const APPEARANCE_CATEGORIES: ContextNavItem[] = [
  { id: 'themes', label: uiText('components.themes.e0ea95'), icon: 'Settings' },
  { id: 'icons', label: uiText('console.icons.3cd9b3'), icon: 'Image' },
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
        ariaLabel={uiText('console.appearance.categories.ebdccf')}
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
        breadcrumbs={['Console', 'Appearance', uiText('components.themes.e0ea95')]}
        title={uiText('components.themes.e0ea95')}
        description={uiText('components.manage.color.themes.and.create.your.own.themes.ca9c7e')}
        icon="Settings"
      >
        <ThemeManager />
      </ContentShell>
    );
  }

  if (category === 'icons') {
    return (
      <ContentShell
        breadcrumbs={['Console', 'Appearance', uiText('console.icons.3cd9b3')]}
        title={uiText('console.icons.3cd9b3')}
        description={uiText('console.manage.icon.packs.for.code.and.cowork.336c63')}
        icon="Image"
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
        description={uiText('console.choose.or.create.patterns.animated.backgrounds.and.reactive.effects.959977')}
        icon="Layers"
      >
        <BackgroundManager />
      </ContentShell>
    );
  }

  return null;
}
