export type DiffLineType = '+' | '-' | ' ';
export type DiffLine = { type: DiffLineType; content: string; oldLineNumber?: number; newLineNumber?: number };
export type DiffHunk = { oldStart: number; oldCount: number; newStart: number; newCount: number; lines: DiffLine[] };
export type FileChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed';
export type FileChangeEntry = {
  changeArea?: 'staged' | 'unstaged' | 'untracked' | 'mixed';
  repositoryId?: string;
  repositoryRelativePath?: string;
  workspaceRelativePath?: string;
  path: string;
  status: FileChangeStatus;
  hunks: DiffHunk[];
  oldPath?: string;
};
