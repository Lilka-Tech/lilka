import type { DiffLine } from '@/server/lilka/projects/worktrees/domain/file-change.types';

export type SelectionPoint = { line: number; offset: number };
export type DiffSelection = { start: SelectionPoint; end: SelectionPoint };

export type PinnedCommentTarget = { kind: 'main' } | { kind: 'side'; conversationId: string };

export type PinnedDiffComment = {
  id: string;
  selection: DiffSelection;
  line: number;
  selectedText: string;
  comment: string;
  target?: PinnedCommentTarget;
};

export function pointComesBefore(left: SelectionPoint, right: SelectionPoint): boolean {
  return left.line < right.line || (left.line === right.line && left.offset < right.offset);
}

/** Clamps a (possibly NaN/negative/out-of-range) line index into a valid array index. */
export function clampLine(lines: DiffLine[], line: number): number {
  if (!Number.isFinite(line)) return 0;
  const max = Math.max(0, lines.length - 1);
  return Math.max(0, Math.min(max, Math.trunc(line)));
}

export function clampOffset(lines: DiffLine[], line: number, offset: number): number {
  const length = lines[clampLine(lines, line)]?.content.length ?? 0;
  if (!Number.isFinite(offset)) return 0;
  return Math.max(0, Math.min(length, Math.trunc(offset)));
}

/**
 * Normalizes a raw selection so that it always describes a valid, forward range
 * within the diff. Line indices are clamped to the array bounds (so endpoints
 * resolved to phantom lines beyond the rendered diff never leak through), offsets
 * are clamped to their line bounds, and endpoints are swapped when the browser
 * reports them in reverse (e.g. a bottom-up drag). Returns null when the two
 * endpoints resolve to the exact same caret position.
 */
export function normalizeSelection(lines: DiffLine[], start: SelectionPoint, end: SelectionPoint): DiffSelection | null {
  if (lines.length === 0) return null;
  const a: SelectionPoint = { line: clampLine(lines, start.line), offset: clampOffset(lines, start.line, start.offset) };
  const b: SelectionPoint = { line: clampLine(lines, end.line), offset: clampOffset(lines, end.line, end.offset) };
  if (a.line === b.line && a.offset === b.offset) return null;
  return pointComesBefore(a, b) ? { start: a, end: b } : { start: b, end: a };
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
  const line = lines[clampLine(lines, selection.start.line)];
  if (!line) return 0;
  return line.type === '-' ? (line.oldLineNumber ?? 0) : (line.newLineNumber ?? 0);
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

/**
 * Resolves a DOM range endpoint to a diff {line, offset}. This is the core of
 * reliable selection capture:
 *
 * 1. When the node lives inside a `[data-selection-line]` span we measure the
 *    caret offset precisely with a Range.
 * 2. Otherwise the endpoint landed on a sibling node (gutter line number, the
 *    +/-/space prefix, or a structural wrapper). Rather than discarding the whole
 *    selection we resolve the nearest `[data-selection-row]` and clamp to the
 *    start or end of that line depending on where the node sits relative to the
 *    line content.
 *
 * Returns null only when the node is not inside the diff root at all, or when the
 * resolved line index is not a real number.
 */
export function resolveDomPoint(node: Node, offset: number, lines: DiffLine[], root: HTMLElement | null): SelectionPoint | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!element) return null;

  const content = element.closest<HTMLElement>('[data-selection-line]');
  if (content && root?.contains(content)) {
    const lineIndex = Number(content.dataset.selectionLine);
    if (!Number.isFinite(lineIndex)) return null;
    const range = content.ownerDocument.createRange();
    range.selectNodeContents(content);
    range.setEnd(node, offset);
    return { line: lineIndex, offset: clampOffset(lines, lineIndex, range.toString().length) };
  }

  const row = element.closest<HTMLElement>('[data-selection-row]');
  if (!row || !root?.contains(row)) return null;
  const lineIndex = Number(row.dataset.selectionRow);
  if (!Number.isFinite(lineIndex)) return null;
  const lineSpan = row.querySelector<HTMLElement>('[data-selection-line]');
  const beforeLineContent = lineSpan ? (node.compareDocumentPosition(lineSpan) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 : false;
  return { line: lineIndex, offset: beforeLineContent ? 0 : (lines[clampLine(lines, lineIndex)]?.content.length ?? 0) };
}
