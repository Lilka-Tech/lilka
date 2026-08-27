import { GitBranchBar } from '@/client/lilka/features/projects/components/GitBranchBar/GitBranchBar';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { BottomBarLeftToggles, BottomBarRightToggles } from '@/client/lilka/layouts/AppBottomBar/bottomBarToggles';

interface AppBottomBarProps {
  projectId: string;
  activeTab: ProjectWorkspaceTab;
  brokerView?: string | null;
  supportsConversationChanges?: boolean;
}

export function AppBottomBar({ projectId, activeTab, brokerView, supportsConversationChanges }: AppBottomBarProps) {
  return (
    <div role="contentinfo" className="lk-electron-bottombar" aria-label="Barra inferior do projeto">
      <BottomBarLeftToggles activeTab={activeTab} brokerView={brokerView} />
      <div className="lk-electron-bottombar__center" aria-hidden="true" />
      <div className="lk-electron-bottombar__right">
        <div className="lk-electron-bottombar__git-cluster">
          <GitBranchBar projectId={projectId} />
        </div>
        <BottomBarRightToggles activeTab={activeTab} brokerView={brokerView} supportsConversationChanges={supportsConversationChanges} />
      </div>
    </div>
  );
}
