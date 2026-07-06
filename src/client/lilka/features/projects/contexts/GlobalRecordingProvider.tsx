import { type ReactNode, useEffect } from 'react';
import { trpc } from '@/client/lilka/service';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';

export function GlobalRecordingProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();

  useEffect(() => {
    globalRecordingSessionManager.setInvalidateRecordings(async (projectId) => {
      await utils.recordingRouter.listByProject.invalidate({ projectId });
    });
    return () => globalRecordingSessionManager.setInvalidateRecordings(null);
  }, [utils.recordingRouter.listByProject]);

  return children;
}
