import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';

export type { AudioInput } from '../lib/recordingCapture';

interface UseRecordingSessionOptions {
  projectId: string;
  onSaved?: (recordingId: string) => void;
}

function useRecordingManagerVersion() {
  return useSyncExternalStore(
    (listener) => globalRecordingSessionManager.subscribe(listener),
    () => globalRecordingSessionManager.getVersion(),
    () => 0,
  );
}

export function useRecordingSession(sessionId: string, options: UseRecordingSessionOptions) {
  const { projectId, onSaved } = options;
  useRecordingManagerVersion();

  useEffect(() => {
    globalRecordingSessionManager.ensureSession(sessionId, projectId);
  }, [sessionId, projectId]);

  useEffect(() => {
    globalRecordingSessionManager.setOnSaved(sessionId, onSaved);
  }, [sessionId, onSaved]);

  const snapshot = globalRecordingSessionManager.getSnapshot(sessionId);

  const toggleDisplaySource = useCallback(
    (source: Parameters<typeof globalRecordingSessionManager.toggleDisplaySource>[1]) => {
      globalRecordingSessionManager.toggleDisplaySource(sessionId, source);
    },
    [sessionId],
  );

  const removeDisplaySource = useCallback(
    (sourceId: string) => {
      globalRecordingSessionManager.removeDisplaySource(sessionId, sourceId);
    },
    [sessionId],
  );

  const toggleAudioInput = useCallback(
    (input: Parameters<typeof globalRecordingSessionManager.toggleAudioInput>[1]) => {
      globalRecordingSessionManager.toggleAudioInput(sessionId, input);
    },
    [sessionId],
  );

  const startRecording = useCallback(() => globalRecordingSessionManager.startRecording(sessionId), [sessionId]);
  const pauseRecording = useCallback(() => globalRecordingSessionManager.pauseRecording(sessionId), [sessionId]);
  const resumeRecording = useCallback(() => globalRecordingSessionManager.resumeRecording(sessionId), [sessionId]);
  const stopRecording = useCallback(() => globalRecordingSessionManager.stopRecording(sessionId), [sessionId]);

  return {
    state: snapshot?.state ?? 'idle',
    elapsedMs: snapshot?.elapsedMs ?? 0,
    error: snapshot?.error ?? null,
    displaySources: snapshot?.displaySources ?? [],
    audioInputs: snapshot?.audioInputs ?? [],
    toggleDisplaySource,
    removeDisplaySource,
    toggleAudioInput,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
  };
}
