import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { config } from '@/client/lilka/config';
import { isElectron } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import type { DesktopSource } from '@/client/lilka/types/electron';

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

import {
  type AudioInput,
  captureDisplayStream,
  composeRecordingStream,
  displaySourceFromTrack,
  emptyRecordingError,
  formatRecordingSourceLabel,
  MIN_RECORDING_BYTES,
  pickRecordingMimeType,
  stopMediaRecorder,
} from '../lib/recordingCapture';
import { recordingRegistry } from '../state/recordingRegistry';

export type { AudioInput } from '../lib/recordingCapture';

type SessionState = 'idle' | 'recording' | 'saving' | 'error';
type Source = { type: 'display' | 'audio'; label: string };

interface UseRecordingSessionOptions {
  onSaved?: (recordingId: string) => void;
}

export function useRecordingSession(projectId: string, options: UseRecordingSessionOptions = {}) {
  const { onSaved } = options;
  const sessionId = useRef(crypto.randomUUID()).current;
  const [state, setState] = useState<SessionState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Granular, per-session selection — captured only when recording starts.
  const [displaySource, setDisplaySource] = useState<DesktopSource | null>(null);
  const [audioInputs, setAudioInputs] = useState<AudioInput[]>([]);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rawStreamsRef = useRef<MediaStream[]>([]);
  const outputStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef(0);
  const stopRef = useRef<() => Promise<void>>(async () => {});
  const captureSourcesRef = useRef<Source[]>([]);

  const utils = trpc.useUtils();
  const electron = isElectron();

  const activeSources = useMemo<Source[]>(() => {
    const list: Source[] = [];
    if (displaySource) list.push({ type: 'display', label: displaySource.name });
    for (const input of audioInputs) list.push({ type: 'audio', label: input.label });
    return list;
  }, [displaySource, audioInputs]);

  const selectDisplay = useCallback((source: DesktopSource | null) => {
    setDisplaySource(source);
    setError(null);
  }, []);

  const toggleAudioInput = useCallback((input: AudioInput) => {
    setAudioInputs((current) =>
      current.some((entry) => entry.deviceId === input.deviceId) ? current.filter((entry) => entry.deviceId !== input.deviceId) : [...current, input],
    );
  }, []);

  const releaseStreams = useCallback(() => {
    for (const stream of rawStreamsRef.current) {
      for (const track of stream.getTracks()) track.stop();
    }
    rawStreamsRef.current = [];
    if (outputStreamRef.current) {
      for (const track of outputStreamRef.current.getTracks()) track.stop();
      outputStreamRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (state === 'recording' || state === 'saving') return;
    if (!displaySource && electron) {
      setError('Selecione uma tela ou janela para gravar.');
      setState('error');
      return;
    }

    setError(null);

    try {
      const displayStream = await captureDisplayStream(electron, displaySource);
      const videoTrack = displayStream.getVideoTracks()[0];
      if (!videoTrack) throw new Error('A fonte selecionada não retornou vídeo.');
      const displayAudioTracks = displayStream.getAudioTracks();

      if (!electron) {
        setDisplaySource(displaySourceFromTrack(videoTrack));
      }

      const composed = await composeRecordingStream(displayStream, audioInputs);
      rawStreamsRef.current = composed.rawStreams;
      audioContextRef.current = composed.audioContext;
      const output = composed.output;

      captureSourcesRef.current = [
        { type: 'display', label: displaySource?.name ?? formatRecordingSourceLabel(videoTrack.label, 'Tela compartilhada') },
        ...displayAudioTracks.map((track) => ({
          type: 'audio' as const,
          label: `Áudio da tela: ${formatRecordingSourceLabel(track.label, 'sistema/aba')}`,
        })),
        ...audioInputs.map((input) => ({ type: 'audio' as const, label: input.label })),
      ];

      videoTrack.onended = () => void stopRef.current();

      const mimeType = pickRecordingMimeType(electron);
      const recorder = new MediaRecorder(output, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.start(1000);

      recorderRef.current = recorder;
      outputStreamRef.current = output;
      startTimeRef.current = Date.now();
      setElapsedMs(0);
      setState('recording');
      recordingRegistry.start({ id: sessionId, label: displaySource?.name ?? videoTrack.label ?? 'Tela', startedAt: startTimeRef.current });
      timerRef.current = setInterval(() => setElapsedMs(Date.now() - startTimeRef.current), 500);
    } catch (err) {
      releaseStreams();
      const isAbort = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'AbortError');
      setError(isAbort ? 'Captura cancelada.' : err instanceof Error ? err.message : 'Falha ao iniciar a gravação.');
      setState('error');
    }
  }, [state, displaySource, audioInputs, sessionId, releaseStreams, electron]);

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    recordingRegistry.stop(sessionId);
    stopTimer();
    if (!recorder || recorder.state === 'inactive') {
      releaseStreams();
      if (state === 'recording') setState('idle');
      return;
    }

    setState('saving');
    const blob = await stopMediaRecorder(recorder, chunksRef.current);
    releaseStreams();

    if (blob.size < MIN_RECORDING_BYTES) {
      setError(emptyRecordingError(electron));
      setState('error');
      return;
    }

    const durationMs = Math.max(1, Date.now() - startTimeRef.current);

    try {
      const now = new Date();
      const name = `Gravação ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

      const urlPath = `/api/recordings/upload/${projectId}?name=${encodeURIComponent(name)}&durationMs=${durationMs}&sources=${encodeURIComponent(JSON.stringify([...captureSourcesRef.current]))}`;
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

      const saved = await response.json();
      await utils.recordingRouter.listByProject.invalidate({ projectId });
      setState('idle');
      setElapsedMs(0);
      onSaved?.(saved.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar a gravação.');
      setState('error');
    }
  }, [projectId, utils, onSaved, sessionId, state, stopTimer, releaseStreams, electron]);

  stopRef.current = stopRecording;

  useEffect(() => {
    return () => {
      stopTimer();
      releaseStreams();
      recordingRegistry.stop(sessionId);
    };
  }, [stopTimer, releaseStreams, sessionId]);

  return {
    state,
    elapsedMs,
    error,
    displaySource,
    audioInputs,
    activeSources,
    selectDisplay,
    toggleAudioInput,
    startRecording,
    stopRecording,
  };
}

function pad(n: number) {
  return n.toString().padStart(2, '0');
}
