import type { DiffLine } from '@/server/lilka/projects/worktrees/domain/file-change.types';
import { highlightDiffLines } from './diffSyntaxHighlight';

self.onmessage = (event: MessageEvent<{ id: number; lines: DiffLine[]; filePath: string }>) => {
  const { id, lines, filePath } = event.data;
  try {
    self.postMessage({ id, tokens: highlightDiffLines(lines, filePath) });
  } catch {
    self.postMessage({ id, tokens: lines.map(() => []) });
  }
};
