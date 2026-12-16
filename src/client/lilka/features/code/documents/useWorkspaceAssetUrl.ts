import { useCallback } from 'react';
import { buildWorkspaceAssetUrl, type WorkspaceAssetUrlOptions } from '@/client/lilka/utils/workspace-asset-url';

export { buildWorkspaceAssetUrl, type WorkspaceAssetUrlOptions };

export function useWorkspaceAssetUrl(projectRoot?: string) {
  return useCallback((path: string, options?: WorkspaceAssetUrlOptions) => buildWorkspaceAssetUrl(path, projectRoot, options), [projectRoot]);
}
