import { useMemo } from 'react';
import { useCoworkWorkspace } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';
import type { ProjectFileOpenTarget } from '@/client/lilka/features/code/hooks/useProjectFileOverlay';
import { resolveOpenTarget } from '@/client/lilka/features/code/utils/projectFileOverlay';

export function useEditorScopeBinding(
  activeFilePath: string | null,
  projectRoot: string,
  overlayEntries: ProjectFileOpenTarget[],
) {
  const cowork = useCoworkWorkspace();

  const binding = useMemo(() => {
    if (!activeFilePath || !projectRoot) return null;
    const fromContext = cowork?.fileBindings.get(activeFilePath);
    if (fromContext) return fromContext;
    return resolveOpenTarget(activeFilePath, projectRoot, overlayEntries, cowork?.activeScopeId);
  }, [activeFilePath, cowork?.activeScopeId, cowork?.fileBindings, overlayEntries, projectRoot]);

  const ioPath = binding?.worktreeAbsolutePath ?? activeFilePath;

  return {
    binding,
    ioPath,
    displayPath: binding?.displayAbsolutePath ?? activeFilePath,
  };
}
