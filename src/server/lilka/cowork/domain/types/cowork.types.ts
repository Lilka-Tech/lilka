export interface FileMeta {
  path: string;
  name: string;
  isDirectory: boolean;
  size?: number;
  mtime?: string;
  mimeHint?: string;
}

export interface Classification {
  suggested: string;
  confidence: number;
  kind?: string;
  reason?: string;
}

export interface ClassificationResult {
  path: string;
  classification: Classification;
}

export interface EnrichedFile extends FileMeta {
  classification: Classification | null;
  /**
   * True when `mtime` is newer than the path's Scout cursor (markPathSeen).
   * Null when the path has no cursor yet (new folder, never observed).
   */
  isNew?: boolean | null;
}

export interface EnrichedFolder {
  path: string;
  files: EnrichedFile[];
  smartHint?: string;
}

export interface DiffFilesResult {
  identical: boolean;
  hashA: string;
  hashB: string;
  sizeA: number;
  sizeB: number;
}

export type SmartFolderKind = 'to-organize' | 'duplicates' | 'screenshots' | 'receipts';

export interface SmartFolder {
  name: string;
  kind: SmartFolderKind;
  count: number;
  icon?: string;
}
