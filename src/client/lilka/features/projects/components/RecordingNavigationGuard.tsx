import { useEffect, useSyncExternalStore } from 'react';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';

function useRecordingManagerVersion() {
  return useSyncExternalStore(
    (listener) => globalRecordingSessionManager.subscribe(listener),
    () => globalRecordingSessionManager.getVersion(),
    () => 0,
  );
}

/** Warns before closing the app while recordings are active. */
export function RecordingNavigationGuard() {
  useRecordingManagerVersion();
  const activeSnapshots = globalRecordingSessionManager.getActiveSnapshots();

  useEffect(() => {
    if (activeSnapshots.length === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [activeSnapshots.length]);

  return null;
}
