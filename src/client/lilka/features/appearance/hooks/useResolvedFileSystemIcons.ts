import { useEffect, useMemo, useRef } from 'react';
import { trpc } from '@/client/lilka/service';
import type { AppearanceSpace, ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

export const DEFAULT_APPEARANCE_ICON_MAX_ENCODED_INPUT_LENGTH = 1500;
export const DEFAULT_APPEARANCE_ICON_MAX_CHUNK_SIZE = 25;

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

export interface AppearanceIconQueryItem {
  kind: 'folder' | 'file';
  name: string;
  path?: string;
  extension?: string;
  languageId?: string;
  expanded?: boolean;
}

export interface PartitionedAppearanceIconChunk {
  startIndex: number;
  targets: FileSystemIconTarget[];
  inputs: AppearanceIconQueryItem[];
}

export interface PartitionAppearanceIconTargetsOptions {
  maxEncodedInputLength?: number;
  maxChunkSize?: number;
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

function toAppearanceIconQueryItem(target: FileSystemIconTarget): AppearanceIconQueryItem {
  return {
    kind: target.isDirectory ? 'folder' : 'file',
    name: target.name,
    path: target.path,
    extension: target.extension,
    languageId: target.languageId,
    expanded: target.isExpanded,
  };
}

export function partitionAppearanceIconTargets(
  targets: readonly FileSystemIconTarget[],
  options: PartitionAppearanceIconTargetsOptions = {},
): PartitionedAppearanceIconChunk[] {
  const maxEncodedInputLength = options.maxEncodedInputLength ?? DEFAULT_APPEARANCE_ICON_MAX_ENCODED_INPUT_LENGTH;
  const maxChunkSize = options.maxChunkSize ?? DEFAULT_APPEARANCE_ICON_MAX_CHUNK_SIZE;
  const chunks: PartitionedAppearanceIconChunk[] = [];

  let currentChunk: PartitionedAppearanceIconChunk | null = null;

  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    if (!target) continue;
    const item = toAppearanceIconQueryItem(target);

    if (!currentChunk) {
      currentChunk = { startIndex: index, targets: [target], inputs: [item] };
      continue;
    }

    const candidateInputs = [...currentChunk.inputs, item];
    const encodedLength = encodeURIComponent(JSON.stringify({ icons: candidateInputs })).length;
    const exceedsItemLimit = currentChunk.inputs.length >= maxChunkSize;
    const exceedsUrlLimit = encodedLength > maxEncodedInputLength;

    if (exceedsItemLimit || exceedsUrlLimit) {
      chunks.push(currentChunk);
      currentChunk = { startIndex: index, targets: [target], inputs: [item] };
      continue;
    }

    currentChunk.targets.push(target);
    currentChunk.inputs.push(item);
  }

  if (currentChunk) {
    chunks.push(currentChunk);
  }

  return chunks;
}

export function createResolvedFileSystemIconMap(
  space: AppearanceSpace,
  targets: FileSystemIconTarget[],
  resolvedIcons: ReadonlyArray<ResolvedIcon | undefined> | undefined,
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
  const prevChunkDatasRef = useRef<ReadonlyArray<ResolvedIcon[] | undefined>>([]);
  const queryTargets = useMemo(() => targets.slice(0, 200), [targets]);
  const chunks = useMemo(() => partitionAppearanceIconTargets(queryTargets), [queryTargets]);
  const iconQueries = trpc.useQueries((t) =>
    chunks.map((chunk) => t.appearanceIconRouter.resolveAppearanceIcons({ icons: chunk.inputs }, { staleTime: 30_000 })),
  );

  const nextChunkDatas = iconQueries.map((query) => query.data);
  const prevChunkDatas = prevChunkDatasRef.current;
  if (prevChunkDatas.length !== nextChunkDatas.length || nextChunkDatas.some((data, index) => data !== prevChunkDatas[index])) {
    prevChunkDatasRef.current = nextChunkDatas;
  }
  const stableChunkDatas = prevChunkDatasRef.current;

  const resolvedIcons = useMemo<(ResolvedIcon | undefined)[] | undefined>(() => {
    if (chunks.length === 0) return undefined;
    let hasAnyData = false;
    const merged: (ResolvedIcon | undefined)[] = new Array(queryTargets.length);
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const chunk = chunks[chunkIndex];
      const chunkData = stableChunkDatas[chunkIndex];
      if (!chunk || !chunkData) continue;
      hasAnyData = true;
      for (let i = 0; i < chunk.targets.length; i += 1) {
        merged[chunk.startIndex + i] = chunkData[i];
      }
    }
    return hasAnyData ? merged : undefined;
  }, [chunks, queryTargets.length, stableChunkDatas]);

  useEffect(() => {
    if (!resolvedIcons) return;
    for (let index = 0; index < queryTargets.length; index += 1) {
      const target = queryTargets[index];
      const icon = resolvedIcons[index];
      if (!target || !icon) continue;
      cachedIconsRef.current.set(target.key, {
        signature: fileSystemIconTargetSignature(space, target),
        icon,
      });
    }
  }, [resolvedIcons, queryTargets, space]);

  return useMemo(() => {
    return createResolvedFileSystemIconMap(space, queryTargets, resolvedIcons, cachedIconsRef.current);
  }, [resolvedIcons, queryTargets, space]);
}
