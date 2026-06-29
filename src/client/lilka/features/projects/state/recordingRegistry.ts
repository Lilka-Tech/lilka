import { useSyncExternalStore } from 'react';

export interface ActiveRecording {
  id: string;
  label: string;
  startedAt: number;
}

const recordings = new Map<string, ActiveRecording>();
const listeners = new Set<() => void>();
let snapshot: ActiveRecording[] = [];

function emit() {
  snapshot = [...recordings.values()];
  for (const listener of listeners) listener();
}

export const recordingRegistry = {
  start(recording: ActiveRecording) {
    recordings.set(recording.id, recording);
    emit();
  },
  stop(id: string) {
    if (recordings.delete(id)) emit();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot(): ActiveRecording[] {
    return snapshot;
  },
};

export function useActiveRecordings(): ActiveRecording[] {
  return useSyncExternalStore(recordingRegistry.subscribe, recordingRegistry.getSnapshot, recordingRegistry.getSnapshot);
}
