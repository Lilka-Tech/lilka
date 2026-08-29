import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { AppBottomBar } from '@/client/lilka/layouts/AppBottomBar/AppBottomBar';
import { projectWorkspaceContextFromPath } from '@/client/lilka/layouts/AppBottomBar/bottomBarToggles';

export function AppBottomBarContainer() {
  const location = useLocation();
  const { projectId, project } = useActiveProject();
  const { activeTab, brokerView } = useMemo(() => projectWorkspaceContextFromPath(location.pathname, location.search), [location.pathname, location.search]);

  if (!projectId) return null;

  return (
    <AppBottomBar
      projectId={projectId}
      activeTab={activeTab}
      brokerView={brokerView}
      supportsConversationChanges={project?.supportsConversationChanges ?? true}
      hasGitRepositories={(project?.gitRepositories.length ?? 0) > 0}
    />
  );
}
