import type { ActivityPanel } from '../../../hooks/useActivityBar';
import { FileExplorer } from './FileExplorer/FileExplorer';
import { SearchPanel } from './SearchPanel/SearchPanel';

interface LeftSidebarProps {
  activePanel: ActivityPanel;
}

export function LeftSidebar({ activePanel }: LeftSidebarProps) {
  return (
    <div
      style={{
        height: '100%',
        background: 'var(--surface-container)',
        borderRight: '1px solid var(--outline-variant)',
      }}
    >
      {activePanel === 'files' && <FileExplorer />}
      {activePanel === 'search' && <SearchPanel />}
    </div>
  );
}
