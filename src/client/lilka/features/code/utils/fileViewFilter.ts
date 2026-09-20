import type { FileNode } from '@/client/lilka/features/code/hooks/useFileTree';
import { classify, type FileTypeCategory, type FileViewPreset } from '@/shared/helpers/file-type-classifier.helper';

/**
 * Client-side view-mode filter (AD-009). The server returns the full listing; the client
 * hides file nodes whose type is not selected. Mirrors the hidden-file (`codeHiddenFilePatterns`)
 * convention: presentation only — never moves, renames, or duplicates files (VIEW-03).
 */

const ALL_TYPES: FileTypeCategory[] = ['markdown', 'image', 'video', 'office', 'code', 'other'];

/** Enxuto (Finder-like) set for non-dev profiles: documents and media, no source code. */
const FINDER_TYPES: FileTypeCategory[] = ['markdown', 'image', 'video', 'office'];

const PRESET_TYPES: Record<FileViewPreset, FileTypeCategory[]> = {
  ide: ALL_TYPES,
  doc: ['markdown'],
  finder: FINDER_TYPES,
};

/**
 * Resolves the selected file-type categories. Explicit `fileViewTypes` win (VIEW-07: manual
 * adjustment survives); otherwise the preset decides (VIEW-05/VIEW-06).
 */
export function resolveVisibleFileTypes(preset: FileViewPreset, explicitTypes?: FileTypeCategory[] | null): FileTypeCategory[] {
  if (explicitTypes && explicitTypes.length > 0) return [...explicitTypes];
  return [...(PRESET_TYPES[preset] ?? ALL_TYPES)];
}

/** True when a leaf file's type is among the selected categories. */
export function isFileNodeVisibleForTypes(name: string, selectedTypes: FileTypeCategory[]): boolean {
  return selectedTypes.includes(classify(name));
}

/**
 * Returns a new tree with non-matching files hidden. Folders that become empty after
 * filtering are hidden (VIEW-11). The `ide`/all-types selection is a no-op passthrough.
 * Node objects are copied, never mutated — original files stay in place on disk (VIEW-03, VIEW-10).
 */
export function filterFileNodesByTypes(nodes: FileNode[], selectedTypes: FileTypeCategory[]): FileNode[] {
  const showsEverything = ALL_TYPES.every((type) => selectedTypes.includes(type));
  if (showsEverything) return nodes;

  const result: FileNode[] = [];
  for (const node of nodes) {
    if (!node.isDirectory) {
      if (isFileNodeVisibleForTypes(node.name, selectedTypes)) result.push(node);
      continue;
    }

    // A directory with no loaded children yet stays visible so it can still be expanded;
    // its contents will be filtered when they arrive. A directory whose loaded children all
    // filter out is hidden (VIEW-11).
    if (!node.children) {
      result.push(node);
      continue;
    }
    const filteredChildren = filterFileNodesByTypes(node.children, selectedTypes);
    if (filteredChildren.length > 0) result.push({ ...node, children: filteredChildren });
  }
  return result;
}
