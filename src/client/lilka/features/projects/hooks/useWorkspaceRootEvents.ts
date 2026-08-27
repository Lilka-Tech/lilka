import { useState } from 'react';
import { trpc } from '@/client/lilka/service';

/** Durable root events drive the UI; periodic query refresh remains a crash/network fallback. */
export function useWorkspaceRootEvents(projectId: string | null, enabled = true) {
  const utils = trpc.useUtils();
  const [cursor, setCursor] = useState(0);
  trpc.workspaceLineageRouter.subscribeWorkspaceRootEvents.useSubscription(
    { projectId: projectId ?? '00000000-0000-0000-0000-000000000000', fromSequence: cursor },
    {
      enabled: enabled && Boolean(projectId),
      onData: (rawEvent) => {
        const event = rawEvent as unknown as { sequence: number; rootId: string };
        setCursor((current) => Math.max(current, event.sequence));
        if (!projectId) return;
        void utils.workspaceLineageRouter.queryWorkspaceRoots.invalidate({ projectId });
        void utils.workspaceLineageRouter.queryWorkspaceReconciliations.invalidate({ projectId });
        void utils.workspaceLineageRouter.queryWorkspaceRootPromotions.invalidate({ rootId: event.rootId });
      },
    },
  );
}
