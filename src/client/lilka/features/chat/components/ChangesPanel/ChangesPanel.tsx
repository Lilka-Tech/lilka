import { type CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Reveal } from '@/client/lilka/components/motion';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Inline } from '@/client/lilka/components/ui/layout';
import type { ReviewLineCommentPayload } from '@/client/lilka/features/chat/components/ChatComposer/ChatComposer';
import { dispatchReviewComment, getActiveParentConversationId } from '@/client/lilka/features/chat/sideChatTargets';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import { t as uiText } from '@/client/lilka/i18n';
import type { DiffLine, FileChangeEntry } from '@/server/lilka/projects/worktrees/domain/file-change.types';
import { type CommentTarget, DiffSelectionCommentPopover } from './DiffSelectionCommentPopover';
import {
  computeDiffCommentPopoverPosition,
  type DiffSelection,
  isPrintableCommentKey,
  linePinnedRole,
  normalizeSelection,
  type PinnedDiffComment,
  pointComesBefore,
  resolveDomPoint,
  type SelectionPoint,
  selectionLineNumber,
  selectionText,
} from './diffSelectionModel';
import type { DiffSyntaxToken } from './diffSyntaxHighlight';
import syntaxStyles from './diffSyntaxHighlight.module.css';
import { diffContentSignature, requestDiffSyntaxHighlight } from './requestDiffSyntaxHighlight';

// ─── Props ─────────────────────────────────────────────────────────────────────

export interface ChangesPanelProps {
  changes: FileChangeEntry[];
  isLoading: boolean;
  error: Error | null;
  focusedFilePath?: string | null;
  showHeader?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  freshness?: 'live' | 'reconciling' | 'stale' | 'failed' | null;
  repositoryIssues?: Array<{ repositoryRelativePath: string; freshness: 'stale' | 'failed'; statusReason?: string | null }>;
  showRepositoryGroups?: boolean;
  /** Active conversation whose side chats are offered as comment targets (null: main only). */
  parentConversationId?: string | null;
  onSendLineComment?: (comment: ReviewLineCommentPayload) => void;
  onOpenFile?: (entry: FileChangeEntry) => void;
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const panelRootStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  minHeight: 0,
  minWidth: 0,
  background: 'var(--lk-bg-2)',
};

const panelHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 14px',
  borderBottom: '1px solid var(--lk-border)',
  flexShrink: 0,
  minWidth: 0,
};

const panelTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const badgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 18,
  height: 18,
  padding: '0 5px',
  borderRadius: 999,
  fontSize: 10,
  fontWeight: 600,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const scrollerStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '12px 0',
  minHeight: 0,
};

const fileCardStyle: CSSProperties = {
  marginBottom: 2,
  minWidth: 0,
};

const fileHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 14px',
  cursor: 'pointer',
  userSelect: 'none',
  minWidth: 0,
  width: '100%',
  border: 0,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
};

const filePathStyle: CSSProperties = {
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
  flex: 1,
};

// Single outer container that wraps every hunk of a file, like GitHub's diff:
// one bordered box per file, with hunks separated only by their `@@` header.
const diffContainerStyle: CSSProperties = {
  margin: '0 8px 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  overflow: 'hidden',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
  lineHeight: 1.5,
};

const hunkHeaderStyle: CSSProperties = {
  padding: '3px 10px',
  background: 'color-mix(in oklab, var(--lk-info) 8%, var(--lk-bg-2))',
  borderBottom: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-3)',
  fontSize: 10,
};

// Separator applied to every hunk header except the first, so consecutive hunks
// inside the same container are divided by a top border (the "space" between them).
const hunkHeaderSeparatorStyle: CSSProperties = {
  ...hunkHeaderStyle,
  borderTop: '1px solid var(--lk-border)',
};

const lineStyle: CSSProperties = {
  display: 'flex',
  minHeight: 20,
  alignItems: 'stretch',
  position: 'relative',
};

const lineAddedStyle: CSSProperties = {
  ...lineStyle,
  background: 'color-mix(in oklab, var(--lk-ok) 8%, transparent)',
};

const lineRemovedStyle: CSSProperties = {
  ...lineStyle,
  background: 'color-mix(in oklab, var(--lk-err) 8%, transparent)',
};

const lineContextStyle: CSSProperties = {
  ...lineStyle,
  background: 'transparent',
};

const lineNumberStyle: CSSProperties = {
  width: 36,
  flexShrink: 0,
  textAlign: 'right',
  padding: '0 6px 0 4px',
  color: 'var(--lk-fg-4)',
  userSelect: 'none',
  fontSize: 10,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
};

const lineContentStyle: CSSProperties = {
  flex: 1,
  padding: '0 8px',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-all',
  minWidth: 0,
  display: 'flex',
  alignItems: 'center',
};

const emptyWrapStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};

const cleanStateStyle: CSSProperties = {
  width: 'min(100%, 360px)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  textAlign: 'center',
  padding: '0 24px',
};

const cleanStateIconStyle: CSSProperties = {
  width: 36,
  height: 36,
  display: 'grid',
  placeItems: 'center',
  borderRadius: 9,
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-3)',
  marginBottom: 14,
};

const cleanStateTitleStyle: CSSProperties = {
  margin: 0,
  color: 'var(--lk-fg)',
  fontSize: 13,
  fontWeight: 650,
  lineHeight: 1.4,
};

const cleanStateDescriptionStyle: CSSProperties = {
  margin: '6px 0 0',
  maxWidth: 300,
  color: 'var(--lk-fg-3)',
  fontSize: 11.5,
  lineHeight: 1.55,
};

const loadingStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  color: 'var(--lk-fg-3)',
  fontSize: 12,
};

// ─── Diff Line Component ───────────────────────────────────────────────────────

function DiffLineRow({
  line,
  lineIndex,
  selection,
  pinnedComments,
  onDrag,
  onPinnedClick,
  tokens,
}: {
  line: DiffLine;
  lineIndex: number;
  selection: DiffSelection | null;
  pinnedComments: PinnedDiffComment[];
  onDrag: (edge: 'start' | 'end') => void;
  onPinnedClick: (commentId: string) => void;
  tokens: DiffSyntaxToken[];
}) {
  const lineNum = line.type === '-' ? line.oldLineNumber : line.newLineNumber;
  const rowStyle = line.type === '+' ? lineAddedStyle : line.type === '-' ? lineRemovedStyle : lineContextStyle;
  const isSelected = selection !== null && lineIndex >= selection.start.line && lineIndex <= selection.end.line;
  const start = isSelected && lineIndex === selection.start.line ? selection.start.offset : 0;
  const end = isSelected && lineIndex === selection.end.line ? selection.end.offset : line.content.length;
  const pinnedOnLine = pinnedComments
    .map((pinned) => ({ pinned, role: linePinnedRole(lineIndex, pinned) }))
    .filter((entry): entry is { pinned: PinnedDiffComment; role: 'inside' | 'end' } => entry.role !== null);
  const pinnedHighlight = !isSelected && pinnedOnLine.length > 0;

  const renderContent = (from = 0, to = line.content.length) => {
    if (tokens.length === 0) return line.content.slice(from, to);
    return tokens
      .filter((token) => token.end > from && token.start < to)
      .map((token) => (
        <span key={token.start} className={token.className || undefined}>
          {token.text.slice(Math.max(0, from - token.start), Math.min(token.text.length, to - token.start))}
        </span>
      ));
  };

  const renderPinnedSegments = () => {
    if (isSelected || pinnedOnLine.length === 0) return renderContent();
    const pinned = pinnedOnLine[0]?.pinned;
    const { start: pinStart, end: pinEnd } = pinned.selection;
    const segmentStart = lineIndex === pinStart.line ? pinStart.offset : 0;
    const segmentEnd = lineIndex === pinEnd.line ? pinEnd.offset : line.content.length;
    const endingPinned = pinnedOnLine.find((entry) => entry.role === 'end');
    return (
      <>
        {renderContent(0, segmentStart)}
        <span style={pinnedExcerptStyle}>{renderContent(segmentStart, segmentEnd)}</span>
        {endingPinned ? (
          <PinnedCommentMarker id={endingPinned.pinned.id} comment={endingPinned.pinned.comment} onClick={() => onPinnedClick(endingPinned.pinned.id)} />
        ) : null}
        {renderContent(segmentEnd)}
      </>
    );
  };

  return (
    <div
      data-selection-row={lineIndex}
      style={{
        ...rowStyle,
        width: '100%',
        padding: 0,
        color: 'inherit',
        textAlign: 'left',
        cursor: 'text',
        zIndex: isSelected ? 2 : pinnedHighlight ? 1 : undefined,
      }}
      className="lk-diff-line-row"
      title={uiText('chat.select.a.passage.to.comment.f12803')}
    >
      <div style={lineNumberStyle}>
        <span>{lineNum ?? ''}</span>
      </div>
      <div style={{ ...lineContentStyle, overflow: 'visible' }}>
        <span style={{ color: line.type === '+' ? 'var(--lk-ok)' : line.type === '-' ? 'var(--lk-err)' : 'inherit' }}>
          {line.type !== ' ' ? line.type : '\u00A0'}
        </span>
        <span data-selection-line={lineIndex} className={syntaxStyles.syntax} style={{ marginLeft: 4, position: 'relative' }}>
          {isSelected ? (
            <>
              {renderContent(0, start)}
              {lineIndex === selection.start.line ? <SelectionStick edge="start" onDrag={() => onDrag('start')} /> : null}
              <span style={selectedExcerptStyle}>{renderContent(start, end)}</span>
              {lineIndex === selection.end.line ? <SelectionStick edge="end" onDrag={() => onDrag('end')} anchor="end" /> : null}
              {renderContent(end)}
            </>
          ) : (
            renderPinnedSegments()
          )}
        </span>
      </div>
    </div>
  );
}

function HunkDiff({
  lines,
  filePath,
  parentConversationId,
  onSendLineComment,
}: {
  lines: DiffLine[];
  filePath: string;
  parentConversationId?: string | null;
  onSendLineComment?: ChangesPanelProps['onSendLineComment'];
}) {
  const selectionId = useId();
  const contentSignature = useMemo(() => diffContentSignature(lines, filePath), [lines, filePath]);
  const [syntax, setSyntax] = useState<{ signature: string; tokens: DiffSyntaxToken[][] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let cancel = () => {};
    try {
      const request = requestDiffSyntaxHighlight(lines, filePath);
      cancel = request.cancel;
      void request.result.then((tokens) => {
        if (!cancelled) setSyntax({ signature: contentSignature, tokens });
      });
    } catch {
      // Worker support is optional; keep the complete plain-text diff usable.
    }
    return () => {
      cancelled = true;
      cancel();
    };
  }, [lines, filePath, contentSignature]);
  const [selection, setSelection] = useState<DiffSelection | null>(null);
  const [draggingEdge, setDraggingEdge] = useState<'start' | 'end' | null>(null);
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [pinnedComments, setPinnedComments] = useState<PinnedDiffComment[]>([]);
  // Ids currently being "moved" to another chat; our own REMOVE broadcast for
  // these must not drop the local pinned marker (we re-add to the new target).
  const movingIdsRef = useRef<Set<string>>(new Set());
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);
  const [addButtonPosition, setAddButtonPosition] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const editingPinned = openCommentId && openCommentId !== 'new' ? (pinnedComments.find((entry) => entry.id === openCommentId) ?? null) : null;
  const composerSelection = editingPinned?.selection ?? selection;
  const composerLine = composerSelection ? selectionLineNumber(lines, composerSelection) : 0;

  const closeComposer = useCallback(() => {
    setOpenCommentId(null);
    setComment('');
    setSelection(null);
    setPopoverPosition(null);
    setAddButtonPosition(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  useEffect(() => {
    const clearSelection = (event: Event) => {
      const activeId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (activeId === selectionId) return;
      closeComposer();
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeComposer();
    };
    const handleOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      // Use Element (not HTMLElement) so clicks landing on the SVG glyph inside a
      // selection-UI control (the "+" button / markers) are still recognized as
      // inside — SVGElement is not an HTMLElement, which previously cleared the
      // selection before the click could open the composer.
      if (target instanceof Element && target.closest('[data-diff-selection-ui]')) return;
      if (openCommentId) return;
      setSelection(null);
      setPopoverPosition(null);
      setAddButtonPosition(null);
      window.getSelection()?.removeAllRanges();
    };
    const handleExternalRemove = (event: Event) => {
      const removedId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!removedId) return;
      if (movingIdsRef.current.has(removedId)) {
        movingIdsRef.current.delete(removedId);
        return;
      }
      // A comment removed elsewhere (e.g. the composer chip's X) must drop its
      // pinned diff marker/excerpt here too.
      setPinnedComments((current) => (current.some((entry) => entry.id === removedId) ? current.filter((entry) => entry.id !== removedId) : current));
      if (openCommentId === removedId) closeComposer();
    };
    window.addEventListener('lilka:diff-selection-active', clearSelection);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('lilka:work:remove-review-from-chat', handleExternalRemove);
    document.addEventListener('pointerdown', handleOutsidePointer);
    return () => {
      window.removeEventListener('lilka:diff-selection-active', clearSelection);
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener('lilka:work:remove-review-from-chat', handleExternalRemove);
      document.removeEventListener('pointerdown', handleOutsidePointer);
    };
  }, [closeComposer, openCommentId, selectionId]);

  const pointFromDom = useCallback((node: Node, offset: number): SelectionPoint | null => resolveDomPoint(node, offset, lines, rootRef.current), [lines]);

  const pointAtPointer = useCallback(
    (x: number, y: number): SelectionPoint | null => {
      const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-selection-line]');
      if (!target || !rootRef.current?.contains(target)) return null;
      const lineIndex = Number(target.dataset.selectionLine);
      const caretApi = document as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
      };
      const position = caretApi.caretPositionFromPoint?.(x, y);
      const fallback = caretApi.caretRangeFromPoint?.(x, y);
      const node = position?.offsetNode ?? fallback?.startContainer;
      const offset = position?.offset ?? fallback?.startOffset;
      if (node && offset !== undefined && target.contains(node)) return pointFromDom(node, offset);
      const rect = target.getBoundingClientRect();
      return { line: lineIndex, offset: x < rect.left + rect.width / 2 ? 0 : (lines[lineIndex]?.content.length ?? 0) };
    },
    [lines, pointFromDom],
  );

  useEffect(() => {
    if (!draggingEdge) return;
    const move = (event: PointerEvent) => {
      const point = pointAtPointer(event.clientX, event.clientY);
      if (!point) return;
      setSelection((current) => {
        if (!current) return current;
        if (draggingEdge === 'start') return pointComesBefore(point, current.end) ? { start: point, end: current.end } : current;
        return pointComesBefore(current.start, point) ? { start: current.start, end: point } : current;
      });
    };
    const stop = () => setDraggingEdge(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [draggingEdge, pointAtPointer]);

  const openComposer = useCallback((nextSelection: DiffSelection, initialComment = '', commentId: string | null = 'new') => {
    setSelection(nextSelection);
    setOpenCommentId(commentId);
    setComment(initialComment);
  }, []);

  const captureSelection = () => {
    if (!onSendLineComment) return;
    const nativeSelection = window.getSelection();
    if (!nativeSelection || nativeSelection.isCollapsed || nativeSelection.rangeCount === 0) return;
    const range = nativeSelection.getRangeAt(0);
    const start = pointFromDom(range.startContainer, range.startOffset);
    const end = pointFromDom(range.endContainer, range.endOffset);
    if (!start || !end) return;
    const normalized = normalizeSelection(lines, start, end);
    if (!normalized) return;
    window.dispatchEvent(new CustomEvent('lilka:diff-selection-active', { detail: { id: selectionId } }));
    setSelection(normalized);
    setOpenCommentId(null);
    setComment('');
    nativeSelection.removeAllRanges();
  };

  useEffect(() => {
    if (!selection || openCommentId || !onSendLineComment) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return;
      if (!isPrintableCommentKey(event)) return;
      event.preventDefault();
      openComposer(selection, event.key, 'new');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onSendLineComment, openCommentId, openComposer, selection]);

  // Resolves a rect to anchor selection UI (popover / add button) to. Prefers the
  // rendered end drag-stick, but falls back to the end line's content span or row
  // so the UI still appears when the stick is absent — e.g. when the selection ends
  // on a line clipped by the diff line limit, or before the stick has mounted.
  const resolveEndAnchorRect = useCallback((endLine: number | null): DOMRect | null => {
    const root = rootRef.current;
    if (!root) return null;
    const stick = root.querySelector('[data-selection-anchor="end"]');
    if (stick) return stick.getBoundingClientRect();
    if (endLine === null) return null;
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(endLine)) : String(endLine);
    const lineSpan = root.querySelector(`[data-selection-line="${escaped}"]`);
    if (lineSpan) return lineSpan.getBoundingClientRect();
    const row = root.querySelector(`[data-selection-row="${escaped}"]`);
    return row ? row.getBoundingClientRect() : null;
  }, []);

  const updatePopoverPosition = useCallback(() => {
    if (!openCommentId || !composerSelection || !rootRef.current) {
      setPopoverPosition(null);
      return;
    }
    const pinnedAnchor = openCommentId !== 'new' ? rootRef.current.querySelector(`[data-pinned-comment-id="${openCommentId}"]`) : null;
    const anchorRect = pinnedAnchor ? pinnedAnchor.getBoundingClientRect() : resolveEndAnchorRect(composerSelection.end.line);
    if (!anchorRect) {
      setPopoverPosition(null);
      return;
    }
    setPopoverPosition(computeDiffCommentPopoverPosition(anchorRect));
  }, [composerSelection, openCommentId, resolveEndAnchorRect]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useLayoutEffect(() => {
    updatePopoverPosition();
  }, [comment, composerSelection, openCommentId, lines, updatePopoverPosition]);

  useEffect(() => {
    if (!openCommentId) return;
    const handleReposition = () => updatePopoverPosition();
    window.addEventListener('resize', handleReposition);
    document.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      document.removeEventListener('scroll', handleReposition, true);
    };
  }, [openCommentId, updatePopoverPosition]);

  const showAddButton = Boolean(selection) && !openCommentId && Boolean(onSendLineComment);

  const updateAddButtonPosition = useCallback(() => {
    if (!showAddButton || !selection || !rootRef.current) {
      setAddButtonPosition(null);
      return;
    }
    const rect = resolveEndAnchorRect(selection.end.line);
    if (!rect) {
      setAddButtonPosition(null);
      return;
    }
    const margin = 8;
    const size = 24;
    const left = Math.max(margin, Math.min(rect.left + 6, window.innerWidth - size - margin));
    const top = Math.max(margin, Math.min(rect.bottom + 4, window.innerHeight - size - margin));
    setAddButtonPosition({ top, left });
  }, [showAddButton, selection, resolveEndAnchorRect]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reposition whenever the selection or content changes.
  useLayoutEffect(() => {
    updateAddButtonPosition();
  }, [selection, lines, updateAddButtonPosition]);

  useEffect(() => {
    if (!showAddButton) return;
    const handleReposition = () => updateAddButtonPosition();
    window.addEventListener('resize', handleReposition);
    document.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      document.removeEventListener('scroll', handleReposition, true);
    };
  }, [showAddButton, updateAddButtonPosition]);

  const handlePinnedClick = useCallback(
    (commentId: string) => {
      const pinned = pinnedComments.find((entry) => entry.id === commentId);
      if (!pinned) return;
      openComposer(pinned.selection, pinned.comment, pinned.id);
    },
    [openComposer, pinnedComments],
  );

  const handleSubmitComment = (target: CommentTarget = { kind: 'main' }) => {
    if (!comment.trim() || !composerSelection || !onSendLineComment) return;
    const trimmed = comment.trim();
    const nextSelectedText = selectionText(lines, composerSelection);
    const nextLine = selectionLineNumber(lines, composerSelection);

    if (editingPinned) {
      setPinnedComments((current) =>
        current.map((entry) => (entry.id === editingPinned.id ? { ...entry, comment: trimmed, selectedText: nextSelectedText, line: nextLine } : entry)),
      );
      if (target.kind === 'main') {
        window.dispatchEvent(
          new CustomEvent('lilka:work:update-review-to-chat', {
            detail: { id: editingPinned.id, filePath, line: nextLine, content: nextSelectedText, comment: trimmed },
          }),
        );
      } else {
        // Move to a different chat: drop from other drafts, re-add to the target
        // with the same id. Mark as "moving" so our own REMOVE listener keeps the pin.
        movingIdsRef.current.add(editingPinned.id);
        window.dispatchEvent(new CustomEvent('lilka:work:remove-review-from-chat', { detail: { id: editingPinned.id } }));
        void dispatchReviewComment(target, parentConversationId ?? getActiveParentConversationId(), {
          id: editingPinned.id,
          filePath,
          line: nextLine,
          content: nextSelectedText,
          comment: trimmed,
        });
      }
      closeComposer();
      return;
    }

    const commentId = crypto.randomUUID();
    const detail = { id: commentId, filePath, line: nextLine, content: nextSelectedText, comment: trimmed };
    if (target.kind === 'main') {
      // Preserve the existing main-chat delivery path (host wires onSendLineComment).
      onSendLineComment(detail);
    } else {
      void dispatchReviewComment(target, parentConversationId ?? getActiveParentConversationId(), detail);
    }
    setPinnedComments((current) => [
      ...current,
      {
        id: commentId,
        selection: composerSelection,
        line: nextLine,
        selectedText: nextSelectedText,
        comment: trimmed,
      },
    ]);
    closeComposer();
  };

  const handleDeleteComment = () => {
    if (!editingPinned) return;
    setPinnedComments((current) => current.filter((entry) => entry.id !== editingPinned.id));
    window.dispatchEvent(new CustomEvent('lilka:work:remove-review-from-chat', { detail: { id: editingPinned.id } }));
    closeComposer();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the diff block captures native text selection across multiple rows.
    <div ref={rootRef} onMouseUp={captureSelection}>
      {lines.map((line, lineIndex) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: diff lines are immutable within a parsed hunk.
        <DiffLineRow
          key={lineIndex}
          line={line}
          lineIndex={lineIndex}
          selection={selection}
          pinnedComments={pinnedComments}
          onDrag={setDraggingEdge}
          onPinnedClick={handlePinnedClick}
          tokens={syntax?.signature === contentSignature ? (syntax.tokens[lineIndex] ?? []) : []}
        />
      ))}
      {showAddButton && addButtonPosition ? (
        <AddCommentButton
          top={addButtonPosition.top}
          left={addButtonPosition.left}
          onClick={() => {
            if (selection) openComposer(selection, '', 'new');
          }}
        />
      ) : null}
      {openCommentId && composerSelection && popoverPosition ? (
        <DiffSelectionCommentPopover
          top={popoverPosition.top}
          left={popoverPosition.left}
          comment={comment}
          editing={Boolean(editingPinned)}
          filePath={filePath}
          line={composerLine}
          parentConversationId={parentConversationId}
          onCommentChange={setComment}
          onCancel={closeComposer}
          onSubmit={handleSubmitComment}
          onDelete={editingPinned ? handleDeleteComment : undefined}
        />
      ) : null}
    </div>
  );
}

const selectedExcerptStyle: CSSProperties = {
  background: 'color-mix(in oklab, var(--lk-accent) 22%, transparent)',
  color: 'var(--lk-fg)',
  borderRadius: 2,
  boxDecorationBreak: 'clone',
};

function AddCommentButton({ top, left, onClick }: { top: number; left: number; onClick: () => void }) {
  return createPortal(
    <button
      type="button"
      data-diff-selection-ui="add"
      aria-label={uiText('chat.comment.on.selection.8af6f4')}
      title={uiText('chat.comment.on.selection.8af6f4')}
      onPointerDown={(event) => {
        // Prevent the outside-pointer handler from clearing the selection before
        // the click resolves, and keep the native selection intact.
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      style={{
        position: 'fixed',
        top,
        left,
        zIndex: 'var(--lk-z-tooltip)',
        display: 'inline-grid',
        placeItems: 'center',
        width: 24,
        height: 24,
        padding: 0,
        border: '1px solid color-mix(in oklab, var(--lk-accent) 45%, var(--lk-border))',
        borderRadius: 999,
        background: 'var(--lk-accent)',
        color: 'var(--lk-on-accent, white)',
        boxShadow: 'var(--lk-sh-2)',
        cursor: 'pointer',
      }}
    >
      <Icon name="Plus" size="sm" style={{ width: 13, height: 13 }} />
    </button>,
    document.body,
  );
}

const pinnedExcerptStyle: CSSProperties = {
  background: 'color-mix(in oklab, var(--lk-accent) 12%, transparent)',
  color: 'var(--lk-fg)',
  borderRadius: 2,
  boxDecorationBreak: 'clone',
};

function PinnedCommentMarker({ id, comment, onClick }: { id: string; comment: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-diff-selection-ui="marker"
      data-pinned-comment-id={id}
      aria-label={uiText('chat.open.comment.77358d')}
      title={comment}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      style={{
        position: 'relative',
        zIndex: 3,
        display: 'inline-grid',
        placeItems: 'center',
        width: 18,
        height: 18,
        marginLeft: 4,
        padding: 0,
        border: '1px solid color-mix(in oklab, var(--lk-accent) 45%, var(--lk-border))',
        borderRadius: 999,
        background: 'var(--lk-accent)',
        color: 'var(--lk-on-accent, white)',
        boxShadow: 'var(--lk-sh-2)',
        cursor: 'pointer',
        verticalAlign: 'text-bottom',
      }}
    >
      <Icon name="Chat" size="sm" style={{ width: 10, height: 10 }} />
    </button>
  );
}

function SelectionStick({ edge, onDrag, anchor }: { edge: 'start' | 'end'; onDrag: () => void; anchor?: 'end' }) {
  return (
    <span
      data-diff-selection-ui="stick"
      data-selection-anchor={anchor}
      aria-hidden="true"
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onDrag();
      }}
      style={{
        position: 'relative',
        display: 'inline-block',
        width: 0,
        height: '1em',
        verticalAlign: 'text-bottom',
        cursor: 'ew-resize',
        zIndex: 3,
      }}
    >
      <span
        style={{
          position: 'absolute',
          left: -1,
          top: -2,
          width: 2,
          height: 'calc(1em + 4px)',
          borderRadius: 999,
          background: 'var(--lk-accent)',
          boxShadow: '0 0 0 1px var(--lk-bg-2)',
        }}
      />
      <span
        style={{
          position: 'absolute',
          left: -3,
          top: edge === 'start' ? -5 : 'auto',
          bottom: edge === 'end' ? -5 : 'auto',
          width: 6,
          height: 6,
          borderRadius: 999,
          background: 'var(--lk-accent)',
        }}
      />
    </span>
  );
}

// ─── File Change Card ──────────────────────────────────────────────────────────

const INITIAL_DIFF_LINE_LIMIT = 240;
const DIFF_LINE_PAGE_SIZE = 500;

// File-level pagination. Large diffs (hundreds of changed files) must not mount
// every file card at once — that floods the DOM with selection handlers, syntax
// worker requests and observers, which can leave the panel blank/frozen. We
// render an initial batch and reveal more as the user scrolls near the bottom.
const INITIAL_FILE_LIMIT = 50;
const FILE_PAGE_SIZE = 50;

export function limitDiffHunks(hunks: FileChangeEntry['hunks'], lineLimit: number): FileChangeEntry['hunks'] {
  const visible: FileChangeEntry['hunks'] = [];
  let remaining = Math.max(0, lineLimit);
  for (const hunk of hunks) {
    if (remaining === 0) break;
    const lines = hunk.lines.slice(0, remaining);
    if (lines.length > 0) visible.push(lines.length === hunk.lines.length ? hunk : { ...hunk, lines });
    remaining -= lines.length;
  }
  return visible;
}

function FileChangeCard({
  entry,
  parentConversationId,
  onSendLineComment,
  onOpenFile,
}: {
  entry: FileChangeEntry;
  parentConversationId?: string | null;
  onSendLineComment?: ChangesPanelProps['onSendLineComment'];
  onOpenFile?: ChangesPanelProps['onOpenFile'];
}) {
  // Open files by default; line pagination still bounds the initial DOM for large diffs.
  const [collapsed, setCollapsed] = useState(false);
  const [visibleLineLimit, setVisibleLineLimit] = useState(INITIAL_DIFF_LINE_LIMIT);
  const cardRef = useRef<HTMLDivElement>(null);
  const [visited, setVisited] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (visited || !cardRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisited(true);
          observer.disconnect();
        }
      },
      { rootMargin: '500px' },
    );
    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [visited]);
  const totalLineCount = useMemo(() => entry.hunks.reduce((total, hunk) => total + hunk.lines.length, 0), [entry.hunks]);
  const visibleHunks = useMemo(() => limitDiffHunks(entry.hunks, visibleLineLimit), [entry.hunks, visibleLineLimit]);
  const visibleLineCount = Math.min(totalLineCount, visibleLineLimit);
  const diffFingerprint = `${entry.path}:${entry.status}:${entry.changeArea ?? ''}:${entry.hunks.length}:${totalLineCount}`;

  useEffect(() => {
    if (diffFingerprint) setVisibleLineLimit(INITIAL_DIFF_LINE_LIMIT);
  }, [diffFingerprint]);

  const displayPath = entry.oldPath && entry.oldPath !== entry.path ? `${entry.oldPath} → ${entry.path}` : entry.path;

  return (
    <div
      ref={cardRef}
      style={{ ...fileCardStyle, contentVisibility: visited ? 'auto' : undefined, containIntrinsicSize: visited ? 'auto 300px' : undefined }}
      data-change-path={entry.path}
    >
      <Inline align="center" style={{ minWidth: 0 }}>
        <button type="button" style={fileHeaderStyle} onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
          <Icon name={collapsed ? 'ChevR' : 'Chev'} size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: 'var(--lk-fg-3)' }} />
          <span style={filePathStyle} title={displayPath}>
            {displayPath}
          </span>
        </button>
        {onOpenFile ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={
              entry.status === 'deleted'
                ? uiText('chat.deleted.file.fbea66', { value0: displayPath })
                : uiText('chat.viewFullFile.aria', { value0: displayPath })
            }
            title={entry.status === 'deleted' ? uiText('chat.the.file.was.removed.from.this.worktree.3e0911') : uiText('chat.viewFullFile.title')}
            disabled={entry.status === 'deleted'}
            onPointerUp={(event) => event.currentTarget.blur()}
            onClick={() => onOpenFile(entry)}
            style={{ width: 30, height: 30, marginRight: 8, flexShrink: 0, color: 'var(--lk-fg)', opacity: 1 }}
          >
            <Icon name="InspectFile" size="sm" style={{ color: 'var(--lk-fg)' }} />
          </Button>
        ) : null}
      </Inline>

      {!collapsed && !visited && visibleHunks.length > 0 ? (
        <div aria-hidden="true" data-diff-placeholder style={{ height: visibleLineCount * 20 + visibleHunks.length * 24 }} />
      ) : null}
      {!collapsed && visited && visibleHunks.length > 0 && (
        <div style={diffContainerStyle}>
          {visibleHunks.map((hunk, hunkIdx) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: hunks are stable per entry
            <div key={hunkIdx}>
              <div style={hunkIdx === 0 ? hunkHeaderStyle : hunkHeaderSeparatorStyle}>
                @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
              </div>
              <HunkDiff lines={hunk.lines} filePath={entry.path} parentConversationId={parentConversationId} onSendLineComment={onSendLineComment} />
            </div>
          ))}
        </div>
      )}
      {!collapsed && visibleLineCount < totalLineCount ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '2px 10px 12px' }}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setVisibleLineLimit((current) => Math.min(totalLineCount, current + DIFF_LINE_PAGE_SIZE))}
            aria-label={uiText('chat.load.more.lines.from.f89ef9', { value0: entry.path })}
          >
            {uiText('components.show.more.d30954')} {Math.min(DIFF_LINE_PAGE_SIZE, totalLineCount - visibleLineCount)} {uiText('components.rows.2e043f')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ─── Main Component ────────────────────────────────────────────────────────────

export function ChangesPanel({
  changes,
  isLoading,
  error,
  focusedFilePath = null,
  showHeader = true,
  emptyTitle = uiText('chat.no.changes.in.this.conversation.54d7f2'),
  emptyDescription = uiText('chat.when.the.agent.edits.files.the.diff.will.appear.33ae3c'),
  freshness = null,
  repositoryIssues = [],
  showRepositoryGroups: showRepositoryGroupsProp,
  parentConversationId = null,
  onSendLineComment,
  onOpenFile,
}: ChangesPanelProps) {
  const { containerRef } = useAutoScroll([changes.length]);
  const repositoryGroups = changes.reduce<Array<{ id: string; label: string; changes: FileChangeEntry[] }>>((groups, change) => {
    const id = change.repositoryId ?? '__legacy__';
    const existing = groups.find((group) => group.id === id);
    if (existing) existing.changes.push(change);
    else groups.push({ id, label: change.repositoryRelativePath || uiText('chat.repository.074421'), changes: [change] });
    return groups;
  }, []);
  const showRepositoryGroups = showRepositoryGroupsProp ?? (repositoryGroups.length > 1 || repositoryGroups.some((group) => group.id !== '__legacy__'));

  // File-level pagination: cap how many file cards mount at once, revealing more
  // as the user scrolls near the end. Reset whenever the change set identity shifts.
  const [visibleFileCount, setVisibleFileCount] = useState(INITIAL_FILE_LIMIT);
  const changesFingerprint = useMemo(
    () => changes.map((change) => `${change.repositoryId ?? ''}:${change.changeArea ?? ''}:${change.path}`).join('|'),
    [changes],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: fingerprint is the stable identity key; using `changes` would reset on unrelated array churn
  useEffect(() => {
    setVisibleFileCount(INITIAL_FILE_LIMIT);
  }, [changesFingerprint]);
  const totalFileCount = changes.length;
  const hasMoreFiles = visibleFileCount < totalFileCount;
  const revealMoreFiles = useCallback(() => setVisibleFileCount((current) => Math.min(totalFileCount, current + FILE_PAGE_SIZE)), [totalFileCount]);

  // Slice each repository group against a single global visible budget so the
  // initial batch and incremental reveals respect the flat change order while
  // preserving the per-repository grouping in the UI.
  const limitedGroups = useMemo(() => {
    let remaining = visibleFileCount;
    return repositoryGroups.map((group) => {
      const slice = remaining > 0 ? group.changes.slice(0, remaining) : [];
      remaining -= slice.length;
      return { ...group, changes: slice };
    });
  }, [repositoryGroups, visibleFileCount]);

  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hasMoreFiles || typeof IntersectionObserver === 'undefined') return;
    const node = loadMoreSentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((item) => item.isIntersecting)) revealMoreFiles();
      },
      { rootMargin: '600px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreFiles, revealMoreFiles]);

  // Scroll-driven fallback: reveal more as the user scrolls near the bottom of the
  // list, covering environments where IntersectionObserver is unavailable.
  useEffect(() => {
    if (!hasMoreFiles) return;
    const el = containerRef.current;
    if (!el) return;
    const onScroll = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 600) revealMoreFiles();
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [hasMoreFiles, revealMoreFiles, containerRef]);

  useEffect(() => {
    if (!focusedFilePath) return;
    const escapedPath = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(focusedFilePath) : focusedFilePath.replace(/["\\]/gu, '\\$&');
    const card = document.querySelector<HTMLElement>(`[data-change-path="${escapedPath}"]`);
    card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusedFilePath]);

  if (isLoading) {
    return (
      <div style={panelRootStyle} aria-busy="true">
        {showHeader && (
          <div style={panelHeaderStyle}>
            <span style={panelTitleStyle}>{uiText('chat.changes.bf529a')}</span>
          </div>
        )}
        <div style={{ ...loadingStyle, display: 'grid', gap: 9 }}>
          <span>{uiText('chat.loading.changes.66533d')}</span>
          {[0, 1, 2].map((item) => (
            <span
              key={item}
              aria-hidden="true"
              style={{ display: 'block', height: item === 0 ? 34 : 62, borderRadius: 7, background: 'color-mix(in oklab, var(--lk-fg) 7%, var(--lk-panel))' }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    const isGitError = /not a git repository|não (?:é|possui) um repositório git/i.test(error.message ?? '');
    return (
      <div style={panelRootStyle}>
        {showHeader && (
          <div style={panelHeaderStyle}>
            <span style={panelTitleStyle}>{uiText('chat.changes.bf529a')}</span>
          </div>
        )}
        <div style={emptyWrapStyle}>
          <EmptyState
            icon="Git"
            title={isGitError ? uiText('chat.git.repository.unavailable.fc9940') : uiText('chat.could.not.load.changes.7107f0')}
            description={isGitError ? uiText('chat.the.changes.panel.requires.a.project.with.an.initialized.b7c5b9') : error.message}
            tone="error"
            density="inline"
          />
        </div>
      </div>
    );
  }

  return (
    <div style={panelRootStyle}>
      {showHeader && (
        <div style={panelHeaderStyle}>
          <span style={panelTitleStyle}>{uiText('chat.changes.bf529a')}</span>
          {changes.length > 0 && <span style={badgeStyle}>{changes.length}</span>}
        </div>
      )}

      {repositoryIssues.length > 0 && (
        <div role="alert" style={repositoryWarningStyle}>
          {repositoryIssues.map((repository) => (
            <div key={`${repository.repositoryRelativePath}:${repository.freshness}`}>
              <strong>{repository.repositoryRelativePath || uiText('chat.repository.074421')}:</strong>{' '}
              {repository.freshness === 'failed'
                ? repository.statusReason || uiText('chat.could.not.refresh.the.diff.6cd14f')
                : uiText('components.the.diff.may.be.outdated.d8f8b7')}
            </div>
          ))}
        </div>
      )}

      {changes.length === 0 ? (
        <div style={emptyWrapStyle}>
          <Reveal as="div" style={cleanStateStyle} role="status">
            <div style={cleanStateIconStyle} aria-hidden="true">
              <Icon name="Git" size="sm" />
            </div>
            <h3 style={cleanStateTitleStyle}>
              {freshness === 'reconciling'
                ? uiText('chat.refreshing.changes.7d227c')
                : freshness === 'stale'
                  ? uiText('chat.changes.are.out.of.date.5d32b0')
                  : emptyTitle}
            </h3>
            <p style={cleanStateDescriptionStyle}>
              {freshness === 'reconciling'
                ? uiText('chat.the.workspace.changed.and.a.new.snapshot.is.being.33464a')
                : freshness === 'stale'
                  ? uiText('chat.could.not.confirm.the.latest.repository.state.yet.1093d1')
                  : emptyDescription}
            </p>
          </Reveal>
        </div>
      ) : (
        <section ref={containerRef} style={scrollerStyle} aria-label={uiText('chat.changes.list.8e6ed9')}>
          {limitedGroups.map((group) =>
            group.changes.length === 0 ? null : (
              <div key={group.id}>
                {showRepositoryGroups && (
                  <div style={repositoryHeaderStyle}>
                    <Icon name="Git" size="sm" />
                    <span title={group.label}>{group.label || '.'}</span>
                    <span style={badgeStyle}>{group.changes.length}</span>
                  </div>
                )}
                {group.changes.map((entry) => (
                  <FileChangeCard
                    key={`${entry.repositoryId ?? ''}:${entry.changeArea ?? ''}:${entry.path}`}
                    entry={entry}
                    parentConversationId={parentConversationId}
                    onSendLineComment={onSendLineComment}
                    onOpenFile={onOpenFile}
                  />
                ))}
              </div>
            ),
          )}
          {hasMoreFiles ? (
            <div ref={loadMoreSentinelRef} style={filePaginationFooterStyle} aria-hidden="true">
              <span style={filePaginationHintStyle} role="status">
                {uiText('chat.changes.hiddenFiles', { count: totalFileCount - visibleFileCount })}
              </span>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}

const repositoryHeaderStyle: CSSProperties = {
  position: 'sticky',
  top: 0,
  zIndex: 'var(--lk-z-sticky)',
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  minHeight: 32,
  padding: '6px 14px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  fontSize: 11.5,
  fontWeight: 600,
};
const repositoryWarningStyle: CSSProperties = {
  flexShrink: 0,
  display: 'grid',
  gap: 3,
  padding: '8px 12px',
  borderBottom: '1px solid color-mix(in oklab, var(--lk-warning) 35%, var(--lk-border))',
  background: 'color-mix(in oklab, var(--lk-warning) 9%, var(--lk-bg-2))',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
};

const filePaginationFooterStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 6,
  padding: '12px 10px 20px',
};

const filePaginationHintStyle: CSSProperties = {
  color: 'var(--lk-fg-3)',
  fontSize: 11,
};
