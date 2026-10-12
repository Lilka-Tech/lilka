import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import type { ReviewAuxiliaryView } from './workPanelTabsHostContext';

let request: { projectId: string; view: ReviewAuxiliaryView } | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getSnapshot = () => request;

export function useOpenWorkPanel() {
  const { projectId } = useActiveProject();
  const { setCodeSidebarHidden } = useWorkspaceChrome();
  return useCallback(
    (view: ReviewAuxiliaryView) => {
      request = { projectId, view };
      setCodeSidebarHidden(false);
      for (const listener of listeners) listener();
    },
    [projectId, setCodeSidebarHidden],
  );
}

export function useWorkAuxiliaryNavigation(onSelect: (view: ReviewAuxiliaryView) => void) {
  const { projectId } = useActiveProject();
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    if (current?.projectId === projectId) onSelect(current.view);
  }, [current, onSelect, projectId]);
}
