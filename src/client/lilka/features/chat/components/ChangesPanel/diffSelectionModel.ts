import type { DiffLine } from '@/server/lilka/worktrees/domain/file-change.types';

export type SelectionPoint = { line: number; offset: number };
export type DiffSelection = { start: SelectionPoint; end: SelectionPoint };

export type PinnedDiffComment = {
  id: string;
  selection: DiffSelection;
  line: number;
  selectedText: string;
  comment: string;
};

export function pointComesBefore(left: SelectionPoint, right: SelectionPoint): boolean {
  return left.line < right.line || (left.line === right.line && left.offset < right.offset);
}

export function selectionText(lines: DiffLine[], selection: DiffSelection): string {
  return lines
    .slice(selection.start.line, selection.end.line + 1)
    .map((line, index, selectedLines) => {
      const start = index === 0 ? selection.start.offset : 0;
      const end = index === selectedLines.length - 1 ? selection.end.offset : line.content.length;
      return line.content.slice(start, end);
    })
    .join('\n');
}

export function selectionLineNumber(lines: DiffLine[], selection: DiffSelection): number {
  const line = lines[selection.start.line];
  return line?.type === '-' ? (line.oldLineNumber ?? 0) : (line.newLineNumber ?? 0);
}

export function linePinnedRole(lineIndex: number, pinned: PinnedDiffComment): 'inside' | 'end' | null {
  const { start, end } = pinned.selection;
  if (lineIndex < start.line || lineIndex > end.line) return null;
  return lineIndex === end.line ? 'end' : 'inside';
}

export const DIFF_COMMENT_POPOVER_WIDTH = 300;

export function computeDiffCommentPopoverPosition(anchorRect: DOMRect): { top: number; left: number } {
  const margin = 12;
  const width = DIFF_COMMENT_POPOVER_WIDTH;
  const estimatedHeight = 240;
  let left = anchorRect.left;
  let top = anchorRect.bottom + 8;

  left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));

  if (top + estimatedHeight > window.innerHeight - margin) {
    top = Math.max(margin, anchorRect.top - estimatedHeight - 8);
  }

  return { top, left };
}

export function isPrintableCommentKey(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.key === 'Escape' || event.key === 'Enter' || event.key === 'Tab') return false;
  return event.key.length === 1;
}
