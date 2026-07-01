import { useEffect, useState } from 'react';
import { readProjectWorkspaceRoot, writeProjectWorkspaceRoot } from '../projectWorkspaceFolderStorage';
import { resolveWorkspacePath, workspacePathNeedsResolution } from '../resolveWorkspacePath';

export function useProjectWorkspaceRoot(projectId: string | null | undefined) {
  const id = projectId ?? '';
  const [workspaceRoot, setWorkspaceRoot] = useState(() => (id ? readProjectWorkspaceRoot(id) : ''));
  const [isResolving, setIsResolving] = useState(false);

  useEffect(() => {
    if (!id) {
      setWorkspaceRoot('');
      return;
    }
    setWorkspaceRoot(readProjectWorkspaceRoot(id));
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const stored = readProjectWorkspaceRoot(id);
    if (!stored || !workspacePathNeedsResolution(stored)) return;

    let cancelled = false;
    setIsResolving(true);
    void resolveWorkspacePath(stored)
      .then((resolved) => {
        if (cancelled || !resolved) return;
        writeProjectWorkspaceRoot(id, resolved);
        setWorkspaceRoot(resolved);
      })
      .catch(() => {
        /* keep stored path; filesystem layer still resolves ~ on requests */
      })
      .finally(() => {
        if (!cancelled) setIsResolving(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const saveWorkspaceRoot = async (path: string) => {
    if (!id) return path.trim();
    const resolved = await resolveWorkspacePath(path);
    writeProjectWorkspaceRoot(id, resolved);
    setWorkspaceRoot(resolved);
    return resolved;
  };

  return { workspaceRoot, isResolving, saveWorkspaceRoot };
}
