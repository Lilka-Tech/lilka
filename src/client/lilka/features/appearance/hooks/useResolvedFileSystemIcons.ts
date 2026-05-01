import { useMemo } from 'react';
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

export function useResolvedFileSystemIcons(space: AppearanceSpace, targets: FileSystemIconTarget[]): Map<string, ResolvedIcon> {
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

  return useMemo(() => {
    const map = new Map<string, ResolvedIcon>();
    const icons = iconsQuery.data ?? [];
    for (let index = 0; index < icons.length; index += 1) {
      const target = queryTargets[index];
      if (target) map.set(target.key, icons[index]);
    }
    return map;
  }, [iconsQuery.data, queryTargets]);
}
