import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { BottomBarLeftToggles, BottomBarRightToggles } from '@/client/lilka/layouts/AppBottomBar/bottomBarToggles';

interface AppBottomBarProps {
  projectId: string;
  activeTab: ProjectWorkspaceTab;
  brokerView?: string | null;
  hasGitRepositories?: boolean;
}

export function AppBottomBar({ activeTab, brokerView, hasGitRepositories }: AppBottomBarProps) {
  return (
    <footer className="lk-electron-bottombar">
      <BottomBarLeftToggles activeTab={activeTab} brokerView={brokerView} />
      <div className="lk-electron-bottombar__center" />
      <div className="lk-electron-bottombar__right">
        <BottomBarRightToggles activeTab={activeTab} brokerView={brokerView} hasGitRepositories={hasGitRepositories} />
      </div>
    </footer>
  );
}
