import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Reveal } from '@/client/lilka/components/motion';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Inline } from '@/client/lilka/components/ui/layout';
import type { ReviewLineCommentPayload } from '@/client/lilka/features/chat/components/ChatComposer/ChatComposer';
import {
  broadcastSelectionCommentActive,
  SELECTION_COMMENT_ACTIVE_EVENT,
} from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';
import { dispatchReviewComment, getActiveParentConversationId } from '@/client/lilka/features/chat/sideChatTargets';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import { t as uiText } from '@/client/lilka/i18n';
import type { DiffLine, FileChangeEntry } from '@/server/lilka/projects/worktrees/domain/file-change.types';
import styles from './ChangesPanel.module.css';
import { type CommentSubmitOptions, type CommentTarget, DiffSelectionCommentPopover } from './DiffSelectionCommentPopover';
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
  /** Optional current branch/HEAD label displayed in the minimal header when worktree is clean. */
  cleanHeaderBranch?: string | null;
  /** Optional short commit SHA displayed alongside the branch label in the clean header. */
  cleanHeaderCommit?: string | null;
  /** Optional discreet shortcut to inspect recent commits when worktree is clean. */
  onViewRecentCommits?: () => void;
  onSendLineComment?: (comment: ReviewLineCommentPayload) => void;
  onOpenFile?: (entry: FileChangeEntry) => void;
}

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
  const rowVariantClass = line.type === '+' ? styles.lineAdded : line.type === '-' ? styles.lineRemoved : styles.lineContext;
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
        <span className={styles.pinnedExcerpt}>{renderContent(segmentStart, segmentEnd)}</span>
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
      style={{ zIndex: isSelected ? 2 : pinnedHighlight ? 1 : undefined }}
      className={`lk-diff-line-row ${styles.line} ${rowVariantClass}`}
      title={uiText('chat.select.a.passage.to.comment.f12803')}
    >
      <div className={styles.lineNumber}>
        <span>{lineNum ?? ''}</span>
      </div>
      <div className={styles.lineContent}>
        <span style={{ color: line.type === '+' ? 'var(--lk-ok)' : line.type === '-' ? 'var(--lk-err)' : 'inherit' }}>
          {line.type !== ' ' ? line.type : '\u00A0'}
        </span>
        <span data-selection-line={lineIndex} className={`${syntaxStyles.syntax} ${styles.selectionLine}`}>
          {isSelected ? (
            <>
              {renderContent(0, start)}
              {lineIndex === selection.start.line ? <SelectionStick edge="start" onDrag={() => onDrag('start')} /> : null}
              <span className={styles.selectedExcerpt}>{renderContent(start, end)}</span>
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
    window.addEventListener(SELECTION_COMMENT_ACTIVE_EVENT, clearSelection);
    window.addEventListener('lilka:message-selection-active', clearSelection);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('lilka:work:remove-review-from-chat', handleExternalRemove);
    document.addEventListener('pointerdown', handleOutsidePointer);
    return () => {
      window.removeEventListener('lilka:diff-selection-active', clearSelection);
      window.removeEventListener(SELECTION_COMMENT_ACTIVE_EVENT, clearSelection);
      window.removeEventListener('lilka:message-selection-active', clearSelection);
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
    broadcastSelectionCommentActive(selectionId);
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
    const pillWidth = 104;
    const pillHeight = 28;
    const left = Math.max(margin, Math.min(rect.left + 6, window.innerWidth - pillWidth - margin));
    const top = Math.max(margin, Math.min(rect.bottom + 6, window.innerHeight - pillHeight - margin));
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

  const handleSubmitComment = (target: CommentTarget = { kind: 'main' }, options?: CommentSubmitOptions) => {
    if (!comment.trim() || !composerSelection || !onSendLineComment) return;
    const trimmed = comment.trim();
    const nextSelectedText = selectionText(lines, composerSelection);
    const nextLine = selectionLineNumber(lines, composerSelection);
    const resolvedParentId = parentConversationId ?? getActiveParentConversationId();

    const updatePinnedTarget = (id: string, resolvedConversationId: string | undefined) => {
      if (!resolvedConversationId) return;
      setPinnedComments((current) =>
        current.map((entry) => (entry.id === id ? { ...entry, target: { kind: 'side', conversationId: resolvedConversationId } } : entry)),
      );
    };

    if (editingPinned) {
      const previousTarget = editingPinned.target ?? { kind: 'main' as const };
      const nextStoredTarget =
        target.kind === 'main'
          ? ({ kind: 'main' } as const)
          : target.kind === 'side'
            ? ({ kind: 'side', conversationId: target.conversationId } as const)
            : previousTarget;
      setPinnedComments((current) =>
        current.map((entry) =>
          entry.id === editingPinned.id ? { ...entry, comment: trimmed, selectedText: nextSelectedText, line: nextLine, target: nextStoredTarget } : entry,
        ),
      );
      if (target.kind === 'main' && previousTarget.kind === 'main') {
        window.dispatchEvent(
          new CustomEvent('lilka:work:update-review-to-chat', {
            detail: { id: editingPinned.id, filePath, line: nextLine, content: nextSelectedText, comment: trimmed },
          }),
        );
      } else if (target.kind === 'main') {
        movingIdsRef.current.add(editingPinned.id);
        window.dispatchEvent(new CustomEvent('lilka:work:remove-review-from-chat', { detail: { id: editingPinned.id } }));
        onSendLineComment({ id: editingPinned.id, filePath, line: nextLine, content: nextSelectedText, comment: trimmed });
      } else {
        // Move to a different chat: drop from other drafts, re-add to the target
        // with the same id. Mark as "moving" so our own REMOVE listener keeps the pin.
        movingIdsRef.current.add(editingPinned.id);
        window.dispatchEvent(new CustomEvent('lilka:work:remove-review-from-chat', { detail: { id: editingPinned.id } }));
        void dispatchReviewComment(target, resolvedParentId, {
          id: editingPinned.id,
          filePath,
          line: nextLine,
          content: nextSelectedText,
          comment: trimmed,
        }).then((resolvedConversationId) => updatePinnedTarget(editingPinned.id, resolvedConversationId));
      }
      closeComposer();
      return;
    }

    const commentId = crypto.randomUUID();
    const detail: ReviewLineCommentPayload = {
      id: commentId,
      filePath,
      line: nextLine,
      content: nextSelectedText,
      comment: trimmed,
      sourceKind: 'diff',
      ...(options?.autoSend ? { autoSend: true } : {}),
    };
    const initialStoredTarget = target.kind === 'side' ? ({ kind: 'side', conversationId: target.conversationId } as const) : ({ kind: 'main' } as const);
    if (target.kind === 'main') {
      // Preserve the existing main-chat delivery path (host wires onSendLineComment).
      onSendLineComment(detail);
    } else {
      void dispatchReviewComment(target, resolvedParentId, detail).then((resolvedConversationId) => updatePinnedTarget(commentId, resolvedConversationId));
    }
    setPinnedComments((current) => [
      ...current,
      {
        id: commentId,
        selection: composerSelection,
        line: nextLine,
        selectedText: nextSelectedText,
        comment: trimmed,
        target: initialStoredTarget,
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
    <div ref={rootRef} data-selection-comment-owner="diff" onMouseUp={captureSelection}>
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
          initialTarget={editingPinned?.target}
          onCommentChange={setComment}
          onCancel={closeComposer}
          onSubmit={handleSubmitComment}
          onDelete={editingPinned ? handleDeleteComment : undefined}
        />
      ) : null}
    </div>
  );
}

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
      className={styles.addCommentButton}
      style={{ top, left }}
    >
      <Icon name="Plus" size="sm" className={styles.addCommentIcon} />
      <span>{uiText('chat.selection.comment')}</span>
    </button>,
    document.body,
  );
}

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
      className={styles.pinnedCommentMarker}
    >
      <Icon name="Chat" size="sm" className={styles.pinnedCommentIcon} />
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
      className={styles.selectionStick}
    >
      <span className={styles.selectionStickBar} />
      <span
        className={styles.selectionStickHandle}
        style={{
          top: edge === 'start' ? -5 : 'auto',
          bottom: edge === 'end' ? -5 : 'auto',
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
      className={styles.fileCard}
      style={{ contentVisibility: visited ? 'auto' : undefined, containIntrinsicSize: visited ? 'auto 300px' : undefined }}
      data-change-path={entry.path}
    >
      <Inline align="center" className={styles.fileHeaderRow}>
        <button type="button" className={styles.fileHeader} onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
          <Icon name={collapsed ? 'ChevR' : 'Chev'} size="sm" className={styles.fileHeaderChevron} />
          <span className={styles.filePath} title={displayPath}>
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
            className={styles.openFileButton}
            style={{ opacity: 1 }}
          >
            <Icon name="InspectFile" size="sm" style={{ color: 'var(--lk-fg)' }} />
          </Button>
        ) : null}
      </Inline>

      {!collapsed && !visited && visibleHunks.length > 0 ? (
        <div aria-hidden="true" data-diff-placeholder style={{ height: visibleLineCount * 20 + visibleHunks.length * 24 }} />
      ) : null}
      {!collapsed && visited && visibleHunks.length > 0 && (
        <div className={styles.diffContainer}>
          {visibleHunks.map((hunk, hunkIdx) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: hunks are stable per entry
            <div key={hunkIdx}>
              <div className={hunkIdx === 0 ? styles.hunkHeader : `${styles.hunkHeader} ${styles.hunkHeaderSeparator}`}>
                @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
              </div>
              <HunkDiff lines={hunk.lines} filePath={entry.path} parentConversationId={parentConversationId} onSendLineComment={onSendLineComment} />
            </div>
          ))}
        </div>
      )}
      {!collapsed && visibleLineCount < totalLineCount ? (
        <div className={styles.loadMoreFooter}>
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
  cleanHeaderBranch = null,
  cleanHeaderCommit = null,
  onViewRecentCommits,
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
      <div className={styles.panelRoot} aria-busy="true">
        {showHeader && (
          <div className={styles.panelHeader}>
            <span className={styles.panelTitle}>{uiText('chat.changes.bf529a')}</span>
          </div>
        )}
        <div className={styles.loadingState}>
          <span>{uiText('chat.loading.changes.66533d')}</span>
          {[0, 1, 2].map((item) => (
            <span key={item} aria-hidden="true" className={styles.skeletonLine} style={{ height: item === 0 ? 34 : 62 }} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    const isGitError = /not a git repository|não (?:é|possui) um repositório git/i.test(error.message ?? '');
    return (
      <div className={styles.panelRoot}>
        {showHeader && (
          <div className={styles.panelHeader}>
            <span className={styles.panelTitle}>{uiText('chat.changes.bf529a')}</span>
          </div>
        )}
        <div className={styles.emptyWrap}>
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
    <div className={styles.panelRoot}>
      {showHeader && (
        <div className={styles.panelHeader}>
          <span className={styles.panelTitle}>{uiText('chat.changes.bf529a')}</span>
          {changes.length > 0 && <span className={styles.badge}>{changes.length}</span>}
        </div>
      )}

      {repositoryIssues.length > 0 && (
        <div role="alert" className={styles.repositoryWarning}>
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
        <div className={styles.cleanContainer}>
          {cleanHeaderBranch ? (
            <div className={styles.cleanHeader} data-git-clean-header="true">
              <span className={styles.cleanHeaderBranch} title={uiText('git.clean.branchHeader', { branch: cleanHeaderBranch })}>
                <Icon name="Git" size="sm" className={styles.cleanHeaderIcon} aria-hidden="true" />
                <span className={styles.cleanHeaderBranchName}>{cleanHeaderBranch}</span>
                {cleanHeaderCommit ? <code className={styles.cleanHeaderCommit}>{cleanHeaderCommit}</code> : null}
              </span>
              {onViewRecentCommits ? (
                <button type="button" className={styles.cleanCommitsBtn} onClick={onViewRecentCommits}>
                  <Icon name="GitCommit" size="sm" aria-hidden="true" />
                  <span>{uiText('git.clean.recentCommits')}</span>
                </button>
              ) : null}
            </div>
          ) : null}
          <div className={styles.emptyWrap}>
            <Reveal as="div" className={styles.cleanState} role="status">
              <div className={styles.cleanStateIcon} aria-hidden="true">
                <Icon name="Git" size="sm" />
              </div>
              <h3 className={styles.cleanStateTitle}>
                {freshness === 'reconciling'
                  ? uiText('chat.refreshing.changes.7d227c')
                  : freshness === 'stale'
                    ? uiText('chat.changes.are.out.of.date.5d32b0')
                    : emptyTitle}
              </h3>
              <p className={styles.cleanStateDescription}>
                {freshness === 'reconciling'
                  ? uiText('chat.the.workspace.changed.and.a.new.snapshot.is.being.33464a')
                  : freshness === 'stale'
                    ? uiText('chat.could.not.confirm.the.latest.repository.state.yet.1093d1')
                    : emptyDescription}
              </p>
              {onViewRecentCommits ? (
                <button type="button" className={styles.cleanStateAction} onClick={onViewRecentCommits}>
                  <Icon name="GitCommit" size="sm" aria-hidden="true" />
                  <span>{uiText('git.clean.recentCommits')}</span>
                </button>
              ) : null}
            </Reveal>
          </div>
        </div>
      ) : (
        <section ref={containerRef} className={styles.scroller} aria-label={uiText('chat.changes.list.8e6ed9')}>
          {limitedGroups.map((group) =>
            group.changes.length === 0 ? null : (
              <div key={group.id}>
                {showRepositoryGroups && (
                  <div className={styles.repositoryHeader}>
                    <Icon name="Git" size="sm" />
                    <span title={group.label}>{group.label || '.'}</span>
                    <span className={styles.badge}>{group.changes.length}</span>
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
            <div ref={loadMoreSentinelRef} className={styles.filePaginationFooter} aria-hidden="true">
              <span className={styles.filePaginationHint} role="status">
                {uiText('chat.changes.hiddenFiles', { count: totalFileCount - visibleFileCount })}
              </span>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
