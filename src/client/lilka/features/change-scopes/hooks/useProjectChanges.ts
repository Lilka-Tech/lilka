import { useState } from 'react';
import { trpc } from '@/client/lilka/service';

export function useProjectChanges(projectId: string | null, enabled = true) {
  const utils = trpc.useUtils();
  const [cursor, setCursor] = useState(0);
  const active = enabled && Boolean(projectId);
  const query = trpc.changeScopeRouter.queryProjectChangeIndex.useQuery(
    { projectId: projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: active, staleTime: 2_000, refetchInterval: active ? 30_000 : false },
  );

  trpc.changeScopeRouter.subscribeProjectChanges.useSubscription(
    { projectId: projectId ?? '00000000-0000-0000-0000-000000000000', fromSequence: cursor },
    {
      enabled: active,
      onData: (rawEvent) => {
        const event = rawEvent as { sequence: number; scopeId: string };
        setCursor((current) => Math.max(current, event.sequence));
        void utils.changeScopeRouter.queryProjectChangeIndex.invalidate({ projectId: projectId as string });
        void utils.changeScopeRouter.queryChangeScopeDiff.invalidate({ scopeId: event.scopeId });
      },
    },
  );

  return query;
}
