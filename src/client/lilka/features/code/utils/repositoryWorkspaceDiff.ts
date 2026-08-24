import type { DiffHunk, DiffLine, FileChangeEntry, FileChangeStatus } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

const CONTEXT_LINES = 3;

function inferStatus(oldContent: string, newContent: string): FileChangeStatus {
  if (!oldContent.trim() && newContent.trim()) return 'added';
  if (oldContent.trim() && !newContent.trim()) return 'deleted';
  return 'modified';
}

function generateAddHunks(content: string): DiffHunk[] {
  const lines = content.split('\n');
  if (lines.length === 0) return [];
  return [
    {
      oldStart: 0,
      oldCount: 0,
      newStart: 1,
      newCount: lines.length,
      lines: lines.map((line, index) => ({ type: '+', content: line, newLineNumber: index + 1 })),
    },
  ];
}

function generateDeleteHunks(content: string): DiffHunk[] {
  const lines = content.split('\n');
  if (lines.length === 0) return [];
  return [
    {
      oldStart: 1,
      oldCount: lines.length,
      newStart: 0,
      newCount: 0,
      lines: lines.map((line, index) => ({ type: '-', content: line, oldLineNumber: index + 1 })),
    },
  ];
}

function computeEdits(oldLines: string[], newLines: string[]): Array<{ type: '+' | '-' | ' '; oldIndex?: number; newIndex?: number }> {
  const n = oldLines.length;
  const m = newLines.length;
  const max = n + m;
  const v = new Int32Array(2 * max + 1);
  const trace: Int32Array[] = [];

  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[k - 1 + max] < v[k + 1 + max])) {
        x = v[k + 1 + max];
      } else {
        x = v[k - 1 + max] + 1;
      }
      let y = x - k;
      while (x < n && y < m && oldLines[x] === newLines[y]) {
        x++;
        y++;
      }
      v[k + max] = x;
      if (x >= n && y >= m) {
        return backtrack(trace, oldLines, newLines, n, m, max);
      }
    }
  }
  return [];
}

function backtrack(
  trace: Int32Array[],
  _oldLines: string[],
  _newLines: string[],
  n: number,
  m: number,
  max: number,
): Array<{ type: '+' | '-' | ' '; oldIndex?: number; newIndex?: number }> {
  const edits: Array<{ type: '+' | '-' | ' '; oldIndex?: number; newIndex?: number }> = [];
  let x = n;
  let y = m;

  for (let d = trace.length - 1; d > 0; d--) {
    const v = trace[d - 1];
    const k = x - y;
    let prevK: number;
    if (k === -d || (k !== d && v[k - 1 + max] < v[k + 1 + max])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = v[prevK + max];
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      x--;
      y--;
      edits.unshift({ type: ' ', oldIndex: x, newIndex: y });
    }
    if (x === prevX && y > prevY) {
      y--;
      edits.unshift({ type: '+', newIndex: y });
    } else if (y === prevY && x > prevX) {
      x--;
      edits.unshift({ type: '-', oldIndex: x });
    }
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    edits.unshift({ type: ' ', oldIndex: x, newIndex: y });
  }
  while (y > 0) {
    y--;
    edits.unshift({ type: '+', newIndex: y });
  }
  while (x > 0) {
    x--;
    edits.unshift({ type: '-', oldIndex: x });
  }
  return edits;
}

function editsToHunks(edits: Array<{ type: '+' | '-' | ' '; oldIndex?: number; newIndex?: number }>, oldLines: string[], newLines: string[]): DiffHunk[] {
  if (edits.length === 0) return [];

  const changeIndices: number[] = [];
  for (let i = 0; i < edits.length; i++) {
    if (edits[i].type !== ' ') changeIndices.push(i);
  }
  if (changeIndices.length === 0) return [];

  const groups: Array<{ start: number; end: number }> = [];
  let groupStart = changeIndices[0];
  let groupEnd = changeIndices[0];

  for (let i = 1; i < changeIndices.length; i++) {
    if (changeIndices[i] - groupEnd <= CONTEXT_LINES * 2) {
      groupEnd = changeIndices[i];
    } else {
      groups.push({ start: groupStart, end: groupEnd });
      groupStart = changeIndices[i];
      groupEnd = changeIndices[i];
    }
  }
  groups.push({ start: groupStart, end: groupEnd });

  const hunks: DiffHunk[] = [];
  for (const group of groups) {
    const contextStart = Math.max(0, group.start - CONTEXT_LINES);
    const contextEnd = Math.min(edits.length - 1, group.end + CONTEXT_LINES);
    const hunkEdits = edits.slice(contextStart, contextEnd + 1);
    const lines: DiffLine[] = [];
    let oldStart = 0;
    let newStart = 0;
    let oldCount = 0;
    let newCount = 0;
    let firstOld = true;
    let firstNew = true;

    for (const edit of hunkEdits) {
      if (edit.type === ' ') {
        if (firstOld && edit.oldIndex !== undefined) {
          oldStart = edit.oldIndex + 1;
          firstOld = false;
        }
        if (firstNew && edit.newIndex !== undefined) {
          newStart = edit.newIndex + 1;
          firstNew = false;
        }
        oldCount++;
        newCount++;
        lines.push({
          type: ' ',
          content: oldLines[edit.oldIndex!],
          oldLineNumber: edit.oldIndex! + 1,
          newLineNumber: edit.newIndex! + 1,
        });
      } else if (edit.type === '-') {
        if (firstOld && edit.oldIndex !== undefined) {
          oldStart = edit.oldIndex + 1;
          firstOld = false;
        }
        if (firstNew) {
          newStart = (edit.oldIndex ?? 0) + 1 - oldCount;
          firstNew = false;
        }
        oldCount++;
        lines.push({ type: '-', content: oldLines[edit.oldIndex!], oldLineNumber: edit.oldIndex! + 1 });
      } else {
        if (firstNew && edit.newIndex !== undefined) {
          newStart = edit.newIndex + 1;
          firstNew = false;
        }
        if (firstOld) {
          oldStart = (edit.newIndex ?? 0) + 1 - newCount;
          firstOld = false;
        }
        newCount++;
        lines.push({ type: '+', content: newLines[edit.newIndex!], newLineNumber: edit.newIndex! + 1 });
      }
    }

    hunks.push({ oldStart: oldStart || 1, oldCount, newStart: newStart || 1, newCount, lines });
  }

  return hunks;
}

function generateHunks(oldContent: string, newContent: string): DiffHunk[] {
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');
  const edits = computeEdits(oldLines, newLines);
  return editsToHunks(edits, oldLines, newLines);
}

/** Cowork column diff: repository current state → workspace current state. */
export function buildRepositoryWorkspaceDiff(
  normalizedPath: string,
  repositoryContent: string,
  workspaceContent: string,
): FileChangeEntry[] {
  if (repositoryContent === workspaceContent) return [];

  const status = inferStatus(repositoryContent, workspaceContent);
  const hunks =
    status === 'added'
      ? generateAddHunks(workspaceContent)
      : status === 'deleted'
        ? generateDeleteHunks(repositoryContent)
        : generateHunks(repositoryContent, workspaceContent);

  if (!hunks.length) return [];

  return [
    {
      path: normalizedPath,
      workspaceRelativePath: normalizedPath,
      status,
      hunks,
    },
  ];
}
