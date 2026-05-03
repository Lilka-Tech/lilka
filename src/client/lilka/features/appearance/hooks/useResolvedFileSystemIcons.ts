import { useEffect, useMemo, useRef } from 'react';
import { trpc } from '@/client/lilka/service';
import type { AppearanceSpace, ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

export interface FileSystemIconTarget {
  key: string;
  name: string;
  isDirectory: boolean;
  path?: string;
  extension?: string;
  languageId?: string;
  isExpanded?: boolean;
}

export interface CachedResolvedIcon {
  signature: string;
  icon: ResolvedIcon;
}

export function fileSystemIconTargetSignature(space: AppearanceSpace, target: FileSystemIconTarget): string {
  return JSON.stringify({
    space: space === 'default' ? 'code' : space,
    name: target.name,
    kind: target.isDirectory ? 'folder' : 'file',
    path: target.path?.replace(/\\/g, '/'),
    extension: target.extension,
    languageId: target.languageId,
    expanded: target.isExpanded,
  });
}

export function createResolvedFileSystemIconMap(
  space: AppearanceSpace,
  targets: FileSystemIconTarget[],
  resolvedIcons: ResolvedIcon[] | undefined,
  cachedIcons: ReadonlyMap<string, CachedResolvedIcon>,
): Map<string, ResolvedIcon> {
  const map = new Map<string, ResolvedIcon>();
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    if (!target) continue;
    const signature = fileSystemIconTargetSignature(space, target);
    const resolvedIcon = resolvedIcons?.[index];
    if (resolvedIcon) {
      map.set(target.key, resolvedIcon);
      continue;
    }
    const cached = cachedIcons.get(target.key);
    if (cached?.signature === signature) map.set(target.key, cached.icon);
  }
  return map;
}

export function useResolvedFileSystemIcons(space: AppearanceSpace, targets: FileSystemIconTarget[]): Map<string, ResolvedIcon> {
  const cachedIconsRef = useRef(new Map<string, CachedResolvedIcon>());
  const queryTargets = useMemo(() => targets.slice(0, 200), [targets]);
  const queryInput = useMemo(
    () => ({
      icons: queryTargets.map((target) => ({
        space: space === 'default' ? ('code' as const) : space,
        kind: target.isDirectory ? ('folder' as const) : ('file' as const),
        name: target.name,
        path: target.path,
        extension: target.extension,
        languageId: target.languageId,
        expanded: target.isExpanded,
      })),
    }),
    [queryTargets, space],
  );
  const iconsQuery = trpc.appearanceRouter.resolveIcons.useQuery(queryInput, {
    enabled: queryInput.icons.length > 0,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!iconsQuery.data) return;
    for (let index = 0; index < queryTargets.length; index += 1) {
      const target = queryTargets[index];
      const icon = iconsQuery.data[index];
      if (!target || !icon) continue;
      cachedIconsRef.current.set(target.key, {
        signature: fileSystemIconTargetSignature(space, target),
        icon,
      });
    }
  }, [iconsQuery.data, queryTargets, space]);

  return useMemo(() => {
    return createResolvedFileSystemIconMap(space, queryTargets, iconsQuery.data, cachedIconsRef.current);
  }, [iconsQuery.data, queryTargets, space]);
}
