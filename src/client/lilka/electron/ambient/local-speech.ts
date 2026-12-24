import { execFile } from 'node:child_process';

export interface LocalSpeechProcess {
  kill(signal?: NodeJS.Signals | number): boolean;
  once(event: 'exit' | 'error', listener: () => void): unknown;
}

const MAX_SPEECH_CHARS = 480;

/**
 * Invokes macOS native `say` for zero-config local TTS fallback when a cloud/MLX
 * audio model is unavailable or offline. Isolated from Electron IPC/WS controllers.
 */
export function spawnMacLocalSpeech(text: string): LocalSpeechProcess | null {
  if (process.platform !== 'darwin') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const sanitized = trimmed.slice(0, MAX_SPEECH_CHARS);
  return execFile('/usr/bin/say', [sanitized]);
}
