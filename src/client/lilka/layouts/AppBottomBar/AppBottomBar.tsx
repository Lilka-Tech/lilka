import { TigRootBar } from '@/client/lilka/features/projects/components/TigRootBar';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { BottomBarLeftToggles, BottomBarRightToggles } from '@/client/lilka/layouts/AppBottomBar/bottomBarToggles';

interface AppBottomBarProps {
  projectId: string;
  activeTab: ProjectWorkspaceTab;
  brokerView?: string | null;
  supportsConversationChanges?: boolean;
  hasGitRepositories?: boolean;
}

export function AppBottomBar({ projectId, activeTab, brokerView, supportsConversationChanges, hasGitRepositories = false }: AppBottomBarProps) {
  return (
    <div role="contentinfo" className="lk-electron-bottombar" aria-label="Barra inferior do projeto">
      <BottomBarLeftToggles activeTab={activeTab} brokerView={brokerView} />
      <div className="lk-electron-bottombar__center">
        {hasGitRepositories ? (
          <div className="lk-electron-bottombar__tig-cluster">
            <TigRootBar projectId={projectId} activeTab={activeTab} hasGitRepositories />
          </div>
        ) : null}
      </div>
      <div className="lk-electron-bottombar__right">
        <BottomBarRightToggles activeTab={activeTab} brokerView={brokerView} supportsConversationChanges={supportsConversationChanges} />
      </div>
    </div>
  );
}
