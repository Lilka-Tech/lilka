import { useEffect, useRef } from 'react';
import type { ProjectWorkspaceTab } from './types';

export const WORKSPACE_ROUTE_PAINT_BUDGET_MS = 250;
export const WORKSPACE_ROUTE_PERFORMANCE_EVENT = 'lilka:workspace-route-performance';

export interface WorkspaceRoutePerformanceDetail {
  from: ProjectWorkspaceTab | null;
  to: ProjectWorkspaceTab;
  durationMs: number;
  withinBudget: boolean;
}

/** Measures route observation to the next paint and exposes it to tests/devtools. */
export function useWorkspaceNavigationPerformance(activeTab: ProjectWorkspaceTab) {
  const previousTabRef = useRef<ProjectWorkspaceTab | null>(null);

  useEffect(() => {
    const from = previousTabRef.current;
    previousTabRef.current = activeTab;
    if (from === null || from === activeTab) return;

    const startedAt = performance.now();
    const frame = requestAnimationFrame(() => {
      const durationMs = performance.now() - startedAt;
      const detail: WorkspaceRoutePerformanceDetail = {
        from,
        to: activeTab,
        durationMs,
        withinBudget: durationMs <= WORKSPACE_ROUTE_PAINT_BUDGET_MS,
      };
      performance.measure(`lilka.workspace.route.${from}.${activeTab}`, { start: startedAt, duration: durationMs });
      window.dispatchEvent(new CustomEvent<WorkspaceRoutePerformanceDetail>(WORKSPACE_ROUTE_PERFORMANCE_EVENT, { detail }));
    });

    return () => cancelAnimationFrame(frame);
  }, [activeTab]);
}
