import { useEffect } from 'react';

export type WorkBrowserAgentActivity = {
  projectId: string;
  command: string;
  tabId?: string;
};

export function useWorkBrowserAgentActivity(
  projectId: string | undefined,
  onActivity: (activity: WorkBrowserAgentActivity) => void,
): void {
  useEffect(() => {
    if (!projectId?.trim()) return;
    const scoped = projectId.trim();
    const unsubscribe = window.electronAPI?.onWorkBrowserAgentActivity?.((payload) => {
      if (payload.projectId !== scoped) return;
      onActivity(payload);
    });
    return () => unsubscribe?.();
  }, [onActivity, projectId]);
}
