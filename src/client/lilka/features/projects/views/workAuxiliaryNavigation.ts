import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import type { ReviewAuxiliaryView } from './workPanelTabsHostContext';

type NavigationRequest = { id: number; projectId: string; view: ReviewAuxiliaryView };

let nextRequestId = 0;
let request: NavigationRequest | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getSnapshot = () => request;

function consumeRequest(id: number) {
  if (request?.id !== id) return;
  request = null;
  for (const listener of listeners) listener();
}

export function resetWorkAuxiliaryNavigation() {
  request = null;
  for (const listener of listeners) listener();
}

export function useOpenWorkPanel() {
  const { projectId } = useActiveProject();
  const { setCodeSidebarHidden } = useWorkspaceChrome();
  return useCallback(
    (view: ReviewAuxiliaryView) => {
      nextRequestId += 1;
      request = { id: nextRequestId, projectId, view };
      setCodeSidebarHidden(false);
      for (const listener of listeners) listener();
    },
    [projectId, setCodeSidebarHidden],
  );
}

export function useWorkAuxiliaryNavigation(onSelect: (view: ReviewAuxiliaryView) => void) {
  const { projectId } = useActiveProject();
  const current = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const lastHandledIdRef = useRef(0);

  useEffect(() => {
    if (!current || current.projectId !== projectId || current.id === lastHandledIdRef.current) return;
    lastHandledIdRef.current = current.id;
    const view = current.view;
    consumeRequest(current.id);
    onSelectRef.current(view);
  }, [current, projectId]);
}
