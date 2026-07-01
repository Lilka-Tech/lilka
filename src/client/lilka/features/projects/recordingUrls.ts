import { config } from '@/client/lilka/config';

function localServerOrigin(): string | null {
  const trpcUrl = config.trpcUrl;
  if (!trpcUrl.startsWith('http')) return null;
  try {
    return new URL(trpcUrl).origin;
  } catch {
    return null;
  }
}

export function getRecordingPlaybackUrl(projectId: string, filename: string): string {
  const path = `/api/recordings/${projectId}/${encodeURIComponent(filename)}`;
  const origin = localServerOrigin();
  return origin ? `${origin}${path}` : path;
}

export function getRecordingFramesUrl(projectId: string, filename: string): string {
  const path = `/api/recordings/${projectId}/${encodeURIComponent(filename)}/frames`;
  const origin = localServerOrigin();
  return origin ? `${origin}${path}` : path;
}
