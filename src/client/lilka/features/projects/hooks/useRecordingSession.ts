import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc } from '@/client/lilka/service';

type SessionState = 'idle' | 'recording' | 'saving' | 'error';
type Source = { type: 'display' | 'audio'; label: string };

export function useRecordingSession(projectId: string) {
  const [state, setState] = useState<SessionState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [activeSources, setActiveSources] = useState<Source[]>([]);
  const [error, setError] = useState<string | null>(null);

  const combinedStream = useRef(new MediaStream());
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef(0);

  const createMutation = trpc.recordingRouter.createRecording.useMutation();

  const addDisplaySource = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      for (const track of stream.getTracks()) {
        combinedStream.current.addTrack(track);
        track.onended = () => {
          combinedStream.current.removeTrack(track);
          setActiveSources((s) => s.filter((src) => src.label !== track.label));
        };
      }
      setActiveSources((s) => [...s, { type: 'display', label: stream.getVideoTracks()[0]?.label ?? 'Screen' }]);
    } catch {
      /* user cancelled */
    }
  }, []);

  const setAudioDevice = useCallback(async (deviceId: string | null) => {
    // Remove existing audio input tracks
    for (const track of combinedStream.current.getAudioTracks()) {
      track.stop();
      combinedStream.current.removeTrack(track);
    }
    setActiveSources((s) => s.filter((src) => src.type !== 'audio'));

    if (!deviceId) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId } });
    for (const track of stream.getAudioTracks()) {
      combinedStream.current.addTrack(track);
    }
    setActiveSources((s) => [...s, { type: 'audio', label: stream.getAudioTracks()[0]?.label ?? 'Microphone' }]);
  }, []);

  const startRecording = useCallback(() => {
    if (combinedStream.current.getTracks().length === 0) return;
    chunksRef.current = [];
    const recorder = new MediaRecorder(combinedStream.current, { mimeType: 'video/webm' });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.start(1000);
    recorderRef.current = recorder;
    startTimeRef.current = Date.now();
    setState('recording');
    timerRef.current = setInterval(() => setElapsedMs(Date.now() - startTimeRef.current), 1000);
  }, []);

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;

    setState('saving');
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });

    const blob = new Blob(chunksRef.current, { type: 'video/webm' });
    const durationMs = Date.now() - startTimeRef.current;

    try {
      const base64 = await blobToBase64(blob);
      const now = new Date();
      const name = `Recording ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
      await createMutation.mutateAsync({ projectId, name, durationMs, data: base64, sources: [...activeSources] });
      setState('idle');
      setElapsedMs(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
      setState('error');
    }
  }, [projectId, activeSources, createMutation]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      for (const track of combinedStream.current.getTracks()) track.stop();
    };
  }, []);

  return { state, elapsedMs, activeSources, error, addDisplaySource, setAudioDevice, startRecording, stopRecording };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1] ?? '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function pad(n: number) {
  return n.toString().padStart(2, '0');
}
