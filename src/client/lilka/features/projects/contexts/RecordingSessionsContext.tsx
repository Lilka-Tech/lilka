import { createContext, type ReactNode, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { trpc } from '@/client/lilka/service';
import {
  type RecordingSessionSnapshot,
  recordingSessionManager,
  type SaveRecordingFn,
} from '../recordingSessionManager';
import { GlobalRecordingDock } from '../components/GlobalRecordingDock';

type RecordingSessionsContextValue = {
  getSnapshotsForProject: (projectId: string) => RecordingSessionSnapshot[];
  getActiveSnapshots: () => RecordingSessionSnapshot[];
  getSnapshot: (sessionId: string) => RecordingSessionSnapshot | null;
  createSession: (projectId: string) => string;
  removeSession: (sessionId: string) => void;
  addDisplaySource: (sessionId: string) => Promise<void>;
  setAudioDevice: (sessionId: string, deviceId: string | null) => Promise<void>;
  startRecording: (sessionId: string) => void;
  stopRecording: (sessionId: string) => Promise<void>;
};

const RecordingSessionsContext = createContext<RecordingSessionsContextValue | null>(null);

function useRecordingManagerVersion() {
  return useSyncExternalStore(
    (listener) => recordingSessionManager.subscribe(listener),
    () => recordingSessionManager.getVersion(),
    () => 0,
  );
}

import { config } from '@/client/lilka/config';

function getBackendUrl(urlPath: string): string {
  const trpcUrl = config.trpcUrl;
  if (trpcUrl.startsWith('http')) {
    const origin = new URL(trpcUrl).origin;
    return `${origin}${urlPath}`;
  }
  if (typeof window !== 'undefined' && window.location.port === '5173') {
    return `http://localhost:3000${urlPath}`;
  }
  return urlPath;
}

async function uploadRecording(projectId: string, name: string, durationMs: number, sources: any[], blob: Blob) {
  const urlPath = `/api/recordings/upload/${projectId}?name=${encodeURIComponent(name)}&durationMs=${durationMs}&sources=${encodeURIComponent(JSON.stringify(sources))}`;
  const url = getBackendUrl(urlPath);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
    },
    body: blob,
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || `Upload failed with status ${response.status}`);
  }

  return response.json();
}

export function RecordingSessionsProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  useRecordingManagerVersion();

  const saveFn: SaveRecordingFn = useMemo(
    () => async (payload) => {
      await uploadRecording(
        payload.projectId,
        payload.name,
        payload.durationMs,
        payload.sources,
        payload.blob,
      );
      await utils.recordingRouter.listByProject.invalidate({ projectId: payload.projectId });
    },
    [utils.recordingRouter.listByProject],
  );

  useEffect(() => {
    recordingSessionManager.setSaveFn(saveFn);
    return () => recordingSessionManager.setSaveFn(null);
  }, [saveFn]);

  const value = useMemo(
    (): RecordingSessionsContextValue => ({
      getSnapshotsForProject: (projectId) => recordingSessionManager.getSnapshotsForProject(projectId),
      getActiveSnapshots: () => recordingSessionManager.getActiveSnapshots(),
      getSnapshot: (sessionId) => recordingSessionManager.getSnapshot(sessionId),
      createSession: (projectId) => recordingSessionManager.createSession(projectId),
      removeSession: (sessionId) => recordingSessionManager.removeSession(sessionId),
      addDisplaySource: (sessionId) => recordingSessionManager.addDisplaySource(sessionId),
      setAudioDevice: (sessionId, deviceId) => recordingSessionManager.setAudioDevice(sessionId, deviceId),
      startRecording: (sessionId) => recordingSessionManager.startRecording(sessionId),
      stopRecording: (sessionId) => recordingSessionManager.stopRecording(sessionId),
    }),
    [],
  );

  return (
    <RecordingSessionsContext.Provider value={value}>
      {children}
      <GlobalRecordingDock />
    </RecordingSessionsContext.Provider>
  );
}

export function useRecordingSessions() {
  const ctx = useContext(RecordingSessionsContext);
  if (!ctx) throw new Error('useRecordingSessions must be used within RecordingSessionsProvider');
  return ctx;
}

export function useProjectRecordingSessions(projectId: string) {
  const sessions = useRecordingSessions();
  useRecordingManagerVersion();
  const snapshots = sessions.getSnapshotsForProject(projectId);
  return { ...sessions, snapshots };
}

export function useRecordingSession(sessionId: string) {
  const sessions = useRecordingSessions();
  useRecordingManagerVersion();
  const snapshot = sessions.getSnapshot(sessionId);
  if (!snapshot) {
    throw new Error(`Recording session ${sessionId} not found`);
  }

  return {
    ...snapshot,
    addDisplaySource: () => sessions.addDisplaySource(sessionId),
    setAudioDevice: (deviceId: string | null) => sessions.setAudioDevice(sessionId, deviceId),
    startRecording: () => sessions.startRecording(sessionId),
    stopRecording: () => sessions.stopRecording(sessionId),
    removeSession: () => sessions.removeSession(sessionId),
  };
}

export function useActiveRecordingsElsewhere(projectId: string) {
  useRecordingManagerVersion();
  return recordingSessionManager.getActiveSnapshots().filter((snapshot) => snapshot.projectId !== projectId);
}

export function useActiveRecordingSnapshots(): RecordingSessionSnapshot[] {
  useRecordingManagerVersion();
  return recordingSessionManager.getActiveSnapshots();
}
