import { useCallback } from 'react';
import { type IconName, iconMap } from '@/client/lilka/components/atoms/Icon';
import type { AppearanceSpace } from '@/server/shared/schemas/appearance-schemas';
import { useAppearanceIconResolver } from './useAppearanceIconResolver';

export type FileSystemIconResolver = (name: string, isDirectory: boolean, isExpanded?: boolean) => IconName;

function coerceIconName(name: string, fallback: IconName): IconName {
  return name in iconMap ? (name as IconName) : fallback;
}

export function useFileSystemIconResolver(space: AppearanceSpace): FileSystemIconResolver {
  const { iconFor } = useAppearanceIconResolver(space);

  return useCallback(
    (name: string, isDirectory: boolean, isExpanded = false) => coerceIconName(iconFor({ name, isDirectory, isExpanded }), isDirectory ? 'Folder' : 'File'),
    [iconFor],
  );
}
