import type React from 'react';
import { useState } from 'react';
import { usePanel } from '@/client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import type { PanelType } from '@/client/lilka/types/panel';
import { ManagementContent } from '../../organisms/ManagementContent/ManagementContent';
import {
  isLocalPanel,
  type LocalPanel,
  ManagementNav,
  type ManagementNavItem,
  type ManagementSection,
  PANEL_TO_SECTION,
} from '../../organisms/ManagementNav/ManagementNav';
import { ManagementLayout } from '../../templates/ManagementLayout/ManagementLayout';

export const ManagementPageContent: React.FC = () => {
  const { activePanel, setActivePanel } = usePanel();
  const [localPanel, setLocalPanel] = useState<LocalPanel | null>(null);

  // Determine which section is active (for nav highlighting)
  const activeSectionFromPanel: ManagementSection | undefined = PANEL_TO_SECTION[activePanel] ?? undefined;

  const handleNavClick = (item: ManagementNavItem) => {
    if (isLocalPanel(item.panel)) {
      setLocalPanel(item.panel);
    } else {
      setLocalPanel(null);
      setActivePanel(item.panel as PanelType);
    }
  };

  // Determine current section for highlighting
  const currentSection: ManagementSection | undefined = localPanel ? (localPanel === 'MARKETPLACE' ? 'marketplace' : 'settings') : activeSectionFromPanel;

  return (
    <div className="film-grain flex h-full flex-col bg-bg text-fg">
      <header className="flex-shrink-0 border-b border-border px-8 pb-5 pt-8">
        <h1 className="m-0 font-display text-3xl font-normal tracking-tight text-fg">Management</h1>
        <p className="m-0 mt-1 font-editorial italic text-fg-muted">Orchestrate agents, skills, and the systems they inhabit.</p>
      </header>
      <div className="flex-1 overflow-hidden">
        <ManagementLayout
          sidebar={<ManagementNav activeSection={currentSection} onSelect={handleNavClick} />}
          content={<ManagementContent localPanel={localPanel} workspacePanel={activePanel} />}
        />
      </div>
    </div>
  );
};
