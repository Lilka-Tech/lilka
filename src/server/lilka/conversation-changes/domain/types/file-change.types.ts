export type DiffLineType = '+' | '-' | ' ';

export type DiffLine = {
  type: DiffLineType;
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
};

export type DiffHunk = {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
};

export type FileChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export type FileChangeEntry = {
  /** Stable identity of the Git repository that owns this path. */
  repositoryId?: string;
  /** Repository location relative to the logical project/bundle root. */
  repositoryRelativePath?: string;
  /** Full location inside the logical workspace, still relative to its root. */
  workspaceRelativePath?: string;
  path: string;
  status: FileChangeStatus;
  hunks: DiffHunk[];
  oldPath?: string;
};
