import type { ActivityPanel } from '@client/lilka/features/code/hooks/useActivityBar';
import { FileExplorer } from './FileExplorer/FileExplorer';
import { SearchPanel } from './SearchPanel/SearchPanel';

interface LeftSidebarProps {
  activePanel: ActivityPanel;
}

export function LeftSidebar({ activePanel }: LeftSidebarProps) {
  return (
    <div className="h-full border-r border-[color:var(--outline-variant)] bg-[color:var(--surface-container)]">
      {activePanel === 'files' && <FileExplorer />}
      {activePanel === 'search' && <SearchPanel />}
    </div>
  );
}
