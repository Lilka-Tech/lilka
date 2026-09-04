import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { BottomBarLeftToggles, BottomBarRightToggles } from '@/client/lilka/layouts/AppBottomBar/bottomBarToggles';

interface AppBottomBarProps {
  projectId: string;
  activeTab: ProjectWorkspaceTab;
  workView?: string | null;
  harnessSubview?: string | null;
  hasGitRepositories?: boolean;
  isHomeProject?: boolean;
}

export function AppBottomBar({ activeTab, workView, harnessSubview, hasGitRepositories, isHomeProject }: AppBottomBarProps) {
  return (
    <footer className="lk-electron-bottombar">
      <BottomBarLeftToggles activeTab={activeTab} workView={workView} harnessSubview={harnessSubview} />
      <div className="lk-electron-bottombar__center" />
      <div className="lk-electron-bottombar__right">
        <BottomBarRightToggles activeTab={activeTab} workView={workView} hasGitRepositories={hasGitRepositories} isHomeProject={isHomeProject} />
      </div>
    </footer>
  );
}
