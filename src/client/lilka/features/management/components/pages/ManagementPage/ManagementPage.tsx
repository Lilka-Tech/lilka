import type React from 'react';
import { useState } from 'react';
import type { PanelType } from '@/client/lilka/types/panel';
import { usePanel } from '@/client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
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
    <ManagementLayout
      sidebar={<ManagementNav activeSection={currentSection} onSelect={handleNavClick} />}
      content={<ManagementContent localPanel={localPanel} workspacePanel={activePanel} />}
    />
  );
};
