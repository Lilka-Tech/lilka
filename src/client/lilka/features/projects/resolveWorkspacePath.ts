import { trpcClient } from '@/client/lilka/service';

export function workspacePathNeedsResolution(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed) return false;
  return trimmed === '~' || trimmed.startsWith('~/') || trimmed.startsWith('~\\');
}

export async function resolveWorkspacePath(path: string): Promise<string> {
  const trimmed = path.trim();
  if (!trimmed) return '';
  const stat = await trpcClient.filesystemRouter.getFileStat.query({ path: trimmed });
  return stat.path;
}

export function isPathWithinWorkspaceRoot(rootPath: string, targetPath: string): boolean {
  const normalizedRoot = rootPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const normalizedTarget = targetPath.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalizedRoot) return true;
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}/`);
}

export function parentWorkspacePath(path: string): string {
  if (path === '~' || path === '/') return path;
  const trimmed = path.replace(/\/$/, '');
  if (trimmed.startsWith('~/')) {
    const parts = trimmed.slice(2).split('/').filter(Boolean);
    return parts.length <= 1 ? '~' : `~/${parts.slice(0, -1).join('/')}`;
  }
  const index = trimmed.lastIndexOf('/');
  return index <= 0 ? '/' : trimmed.slice(0, index);
}

export function joinWorkspaceChildPath(base: string, name: string): string {
  if (base === '/') return `/${name}`;
  if (base === '~') return `~/${name}`;
  return `${base.replace(/\/$/, '')}/${name}`;
}
