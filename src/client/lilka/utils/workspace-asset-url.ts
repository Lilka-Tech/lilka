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

export interface WorkspaceAssetUrlOptions {
  download?: boolean;
}

/**
 * Builds the streaming URL for a workspace file served by
 * `GET /api/workspace-asset`. Works both behind the Vite dev proxy
 * (relative `/trpc`) and in Electron/production (absolute origin).
 */
export function buildWorkspaceAssetUrl(path: string, projectRoot?: string, options: WorkspaceAssetUrlOptions = {}): string {
  const params = new URLSearchParams({ path });
  if (projectRoot) params.set('projectRoot', projectRoot);
  if (options.download) params.set('download', '1');
  const relative = `/api/workspace-asset?${params.toString()}`;
  const origin = localServerOrigin();
  return origin ? `${origin}${relative}` : relative;
}
