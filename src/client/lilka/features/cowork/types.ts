/**
 * Client-side shape used by the cowork explorer. The generated filesystem DTO
 * can include wider metadata, but this view only relies on this stable subset.
 */
export interface EnrichedFile {
  name: string;
  path: string;
  isDirectory: boolean;
  mtime?: string;
  size?: number;
  mimeHint?: string;
}
