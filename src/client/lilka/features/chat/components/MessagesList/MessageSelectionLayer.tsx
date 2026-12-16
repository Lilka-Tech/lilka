import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import {
  type CommentSubmitOptions,
  type CommentTarget,
  DiffSelectionCommentPopover,
} from '@/client/lilka/features/chat/components/ChangesPanel/DiffSelectionCommentPopover';
import {
  broadcastSelectionCommentActive,
  SELECTION_COMMENT_ACTIVE_EVENT,
} from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';
import { dispatchReviewComment } from '@/client/lilka/features/chat/sideChatTargets';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './MessageSelectionLayer.module.css';
import { computeMessageCommentPopoverPosition, isPrintableCommentKey, type PinnedMessageComment } from './markdownSelectionModel';
import { applyCompositeActiveSelection, clearCompositeActiveSelection, updateCompositeActiveSelectionMarks } from './messageActiveSelection';
import { applyMessageHighlights, clearMessageHighlights } from './messageHighlights';
import {
  captureMessageSelection,
  expandSelectionRanges,
  filePathForSelection,
  listSegmentBindings,
  resolveCompositePointFromPointer,
  type SelectionRange,
  selectionTextFromRanges,
} from './messageSelectionSegments';

/**
 * Synthetic file path used to reuse the existing `review-comment` attachment for a
 * comment anchored to an agent response. Stable per message so edits/removals match.
 */
export function messageCommentPath(conversationId: string, messageId: string, segmentKey?: string): string {
  const base = `message:${conversationId}:${messageId}`;
  return segmentKey ? `${base}:${segmentKey}` : base;
}

const UPDATE_EVENT = 'lilka:work:update-review-to-chat';
const REMOVE_EVENT = 'lilka:work:remove-review-from-chat';
const ACTIVE_EVENT = 'lilka:message-selection-active';
const CLEAR_EVENT = 'lilka:message-selection-clear';

type SelectionEndpoint = { segmentKey: string; sourceChar: number; index: number };

const pinnedCommentStore = new Map<string, PinnedMessageComment[]>();

function readPinnedStore(filePath: string): PinnedMessageComment[] {
  return pinnedCommentStore.get(filePath) ?? [];
}

function writePinnedStore(filePath: string, next: PinnedMessageComment[]): void {
  const byId = new Map<string, PinnedMessageComment>();
  for (const entry of next) byId.set(entry.id, entry);
  pinnedCommentStore.set(filePath, [...byId.values()]);
}

/** Test support: clears the in-memory session pin store between test cases. */
export function __resetPinnedCommentStore(): void {
  pinnedCommentStore.clear();
}

type SegmentRegistration = (segmentKey: string, source: string | null) => void;

const SegmentRegistrationContext = createContext<SegmentRegistration | null>(null);

/** Registers one selectable segment inside a message-level {@link MessageSelectionLayer}. */
export function MessageSelectableSegment({ segmentKey, source, children }: { segmentKey?: string; source: string; children: ReactNode }) {
  const register = useContext(SegmentRegistrationContext);
  const key = segmentKey ?? 'default';
  useLayoutEffect(() => {
    if (!register) return;
    register(key, source.trim() ? source : null);
    return () => register(key, null);
  }, [key, register, source]);
  if (!source.trim()) return children;
  return (
    <div data-message-selection-segment={key} className={styles.segment}>
      {children}
    </div>
  );
}

export interface MessageSelectionLayerProps {
  conversationId: string;
  parentConversationId: string;
  messageId: string;
  children: ReactNode;
  disabled?: boolean;
}

export function MessageSelectionLayer({ conversationId, parentConversationId, messageId, children, disabled = false }: MessageSelectionLayerProps) {
  const selectionId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const segmentSourcesRef = useRef(new Map<string, string>());
  const selectionRectRef = useRef<DOMRect | null>(null);
  const movingIdsRef = useRef<Set<string>>(new Set());
  const [selectionRanges, setSelectionRanges] = useState<SelectionRange[] | null>(null);
  const [selectionEndpoints, setSelectionEndpoints] = useState<{ start: SelectionEndpoint; end: SelectionEndpoint } | null>(null);
  const [draggingEdge, setDraggingEdge] = useState<'start' | 'end' | null>(null);
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const messageStorePrefix = `message:${conversationId}:${messageId}`;
  const [pinned, setPinned] = useState<PinnedMessageComment[]>(() => {
    const merged: PinnedMessageComment[] = [];
    for (const [key, entries] of pinnedCommentStore) {
      if (key.startsWith(messageStorePrefix)) merged.push(...entries);
    }
    return merged;
  });
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);
  const [addButtonPosition, setAddButtonPosition] = useState<{ top: number; left: number } | null>(null);

  const registerSegment = useCallback((segmentKey: string, source: string | null) => {
    if (source) segmentSourcesRef.current.set(segmentKey, source);
    else segmentSourcesRef.current.delete(segmentKey);
  }, []);

  const currentFilePath = selectionRanges ? filePathForSelection(conversationId, messageId, selectionRanges) : messageCommentPath(conversationId, messageId);
  const editingPinned = openCommentId && openCommentId !== 'new' ? (pinned.find((entry) => entry.id === openCommentId) ?? null) : null;
  const hasComposerSelection = Boolean(editingPinned) || Boolean(selectionRanges && selectionRanges.length > 0);
  const composerSelectedText = useMemo(() => {
    if (editingPinned) return editingPinned.selectedText;
    const root = rootRef.current;
    if (!root || !selectionRanges) return '';
    return selectionTextFromRanges(listSegmentBindings(root, segmentSourcesRef.current), selectionRanges);
  }, [editingPinned, selectionRanges]);

  const clearSelection = useCallback(() => {
    setSelectionRanges(null);
    setSelectionEndpoints(null);
    setPopoverPosition(null);
    setAddButtonPosition(null);
    selectionRectRef.current = null;
    window.getSelection()?.removeAllRanges();
  }, []);

  const closeComposer = useCallback(() => {
    setOpenCommentId(null);
    setComment('');
    clearSelection();
  }, [clearSelection]);

  const applyEndpoints = useCallback((start: SelectionEndpoint, end: SelectionEndpoint) => {
    const root = rootRef.current;
    if (!root) return;
    const bindings = listSegmentBindings(root, segmentSourcesRef.current);
    const ranges = expandSelectionRanges(bindings, start, end);
    if (ranges.length === 0) return;
    setSelectionEndpoints({ start, end });
    setSelectionRanges(ranges);
  }, []);

  const captureSelection = useCallback(() => {
    if (disabled || draggingEdge) return;
    const nativeSelection = window.getSelection();
    if (!nativeSelection || nativeSelection.isCollapsed || nativeSelection.rangeCount === 0) return;
    const range = nativeSelection.getRangeAt(0);
    const root = rootRef.current;
    if (!root) return;
    const captured = captureMessageSelection(root, range, segmentSourcesRef.current);
    if (!captured) return;
    selectionRectRef.current = captured.rect;
    nativeSelection.removeAllRanges();
    window.dispatchEvent(new CustomEvent(ACTIVE_EVENT, { detail: { id: selectionId } }));
    broadcastSelectionCommentActive(selectionId);
    window.dispatchEvent(new CustomEvent(CLEAR_EVENT, { detail: { id: selectionId } }));
    setSelectionRanges(captured.ranges);
    const bindings = listSegmentBindings(root, segmentSourcesRef.current);
    const startBinding = bindings.find((binding) => binding.key === captured.ranges[0]?.segmentKey);
    const endBinding = bindings.find((binding) => binding.key === captured.ranges[captured.ranges.length - 1]?.segmentKey);
    if (startBinding && endBinding) {
      setSelectionEndpoints({
        start: {
          segmentKey: captured.ranges[0]!.segmentKey,
          sourceChar: captured.ranges[0]!.startChar,
          index: bindings.indexOf(startBinding),
        },
        end: {
          segmentKey: captured.ranges[captured.ranges.length - 1]!.segmentKey,
          sourceChar: captured.ranges[captured.ranges.length - 1]!.endChar,
          index: bindings.indexOf(endBinding),
        },
      });
    }
    setOpenCommentId(null);
    setComment('');
  }, [disabled, draggingEdge, selectionId]);

  useEffect(() => {
    document.addEventListener('mouseup', captureSelection);
    return () => document.removeEventListener('mouseup', captureSelection);
  }, [captureSelection]);

  useEffect(() => {
    if (!draggingEdge || !selectionEndpoints) return;
    const root = rootRef.current;
    if (!root) return;
    const move = (event: PointerEvent | MouseEvent) => {
      event.preventDefault();
      const biasX = draggingEdge === 'start' ? 12 : -12;
      const point = resolveCompositePointFromPointer(event.clientX + biasX, event.clientY, root, segmentSourcesRef.current, draggingEdge);
      if (!point) return;
      if (draggingEdge === 'start') applyEndpoints(point, selectionEndpoints.end);
      else applyEndpoints(selectionEndpoints.start, point);
    };
    const stop = () => setDraggingEdge(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', stop);
    };
  }, [applyEndpoints, draggingEdge, selectionEndpoints]);

  const openComposer = useCallback((ranges: SelectionRange[], initialComment = '', commentId: string | null = 'new') => {
    if (ranges.length === 0) return;
    setSelectionRanges(ranges);
    setSelectionEndpoints(null);
    setOpenCommentId(commentId);
    setComment(initialComment);
  }, []);

  useEffect(() => {
    const clearOnOther = (event: Event) => {
      const activeId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (activeId === selectionId) return;
      closeComposer();
    };
    const clearOnBroadcast = (event: Event) => {
      const activeId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (activeId === selectionId) return;
      if (!openCommentId) clearSelection();
    };
    const handleExternalRemove = (event: Event) => {
      const removedId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!removedId) return;
      if (movingIdsRef.current.has(removedId)) {
        movingIdsRef.current.delete(removedId);
        return;
      }
      setPinned((current) => (current.some((entry) => entry.id === removedId) ? current.filter((entry) => entry.id !== removedId) : current));
      if (openCommentId === removedId) closeComposer();
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeComposer();
    };
    const handleOutsidePointer = (event: PointerEvent) => {
      if (!selectionRanges && !openCommentId) return;
      const target = event.target;
      // Use Element (not HTMLElement): the "+" button and markers wrap an SVG icon,
      // and clicks on the SVG glyph have an SVGElement target — which is not an
      // HTMLElement, so the old guard cleared the selection before the click could
      // open the composer, forcing multiple clicks.
      if (target instanceof Element && target.closest('[data-diff-selection-ui]')) return;
      if (openCommentId) return;
      clearSelection();
      window.dispatchEvent(new CustomEvent(CLEAR_EVENT, { detail: { id: selectionId } }));
    };
    window.addEventListener(ACTIVE_EVENT, clearOnOther);
    window.addEventListener(SELECTION_COMMENT_ACTIVE_EVENT, clearOnOther);
    window.addEventListener('lilka:diff-selection-active', clearOnOther);
    window.addEventListener(CLEAR_EVENT, clearOnBroadcast);
    window.addEventListener('keydown', handleEscape);
    window.addEventListener(REMOVE_EVENT, handleExternalRemove);
    document.addEventListener('pointerdown', handleOutsidePointer, true);
    return () => {
      window.removeEventListener(ACTIVE_EVENT, clearOnOther);
      window.removeEventListener(SELECTION_COMMENT_ACTIVE_EVENT, clearOnOther);
      window.removeEventListener('lilka:diff-selection-active', clearOnOther);
      window.removeEventListener(CLEAR_EVENT, clearOnBroadcast);
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener(REMOVE_EVENT, handleExternalRemove);
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
    };
  }, [clearSelection, closeComposer, openCommentId, selectionId, selectionRanges]);

  useEffect(() => {
    if (!selectionRanges || selectionRanges.length === 0 || openCommentId || disabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return;
      if (!isPrintableCommentKey(event)) return;
      event.preventDefault();
      openComposer(selectionRanges, event.key, 'new');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled, openCommentId, openComposer, selectionRanges]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    clearMessageHighlights(root);
    const bindings = listSegmentBindings(root, segmentSourcesRef.current);
    for (const binding of bindings) {
      const segmentPins: PinnedMessageComment[] = [];
      for (const entry of pinned) {
        if (entry.segmentKey === binding.key) {
          segmentPins.push(entry);
        } else if (entry.segmentKey === '__cross__' && entry.ranges?.length) {
          const lastRange = entry.ranges[entry.ranges.length - 1];
          if (lastRange?.segmentKey === binding.key) {
            segmentPins.push({ ...entry, anchor: { startChar: lastRange.startChar, endChar: lastRange.endChar } });
          }
        }
      }
      applyMessageHighlights(binding.element, binding.source, segmentPins, {
        onMarkerClick: (id) => {
          const entry = pinned.find((pin) => pin.id === id);
          if (!entry) return;
          const ranges =
            entry.ranges && entry.ranges.length > 0
              ? entry.ranges
              : [{ segmentKey: entry.segmentKey, startChar: entry.anchor.startChar, endChar: entry.anchor.endChar }];
          openComposer(ranges, entry.comment, entry.id);
        },
        markerLabel: uiText('chat.open.comment.77358d'),
      });
    }
    if (selectionRanges && !disabled) {
      if (draggingEdge) updateCompositeActiveSelectionMarks(bindings, selectionRanges);
      else {
        applyCompositeActiveSelection(bindings, selectionRanges, {
          onStartDrag: () => setDraggingEdge('start'),
          onEndDrag: () => setDraggingEdge('end'),
        });
      }
    } else if (!selectionRanges || disabled) {
      clearCompositeActiveSelection(bindings);
    }
  }, [disabled, draggingEdge, openComposer, pinned, selectionRanges]);

  useEffect(() => {
    const root = rootRef.current;
    return () => {
      if (!root) return;
      clearMessageHighlights(root);
      clearCompositeActiveSelection(listSegmentBindings(root, segmentSourcesRef.current));
    };
  }, []);

  const resolveAnchorRect = useCallback((): DOMRect | null => {
    const root = rootRef.current;
    if (!root) return null;
    if (openCommentId && openCommentId !== 'new') {
      const marker = root.querySelector(`[data-message-comment-id="${openCommentId}"]`);
      if (marker) return marker.getBoundingClientRect();
    }
    const marks = root.querySelectorAll('[data-message-active-selection]');
    const last = marks[marks.length - 1];
    if (last) return last.getBoundingClientRect();
    return selectionRectRef.current ?? root.getBoundingClientRect();
  }, [openCommentId]);

  const updatePopoverPosition = useCallback(() => {
    if (!openCommentId || !hasComposerSelection) {
      setPopoverPosition(null);
      return;
    }
    const rect = resolveAnchorRect();
    setPopoverPosition(rect ? computeMessageCommentPopoverPosition(rect) : null);
  }, [hasComposerSelection, openCommentId, resolveAnchorRect]);

  useLayoutEffect(() => {
    updatePopoverPosition();
  }, [updatePopoverPosition]);

  useEffect(() => {
    if (!openCommentId) return;
    const reposition = () => updatePopoverPosition();
    window.addEventListener('resize', reposition);
    document.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      document.removeEventListener('scroll', reposition, true);
    };
  }, [openCommentId, updatePopoverPosition]);

  const showAddButton = Boolean(selectionRanges) && !openCommentId && !disabled;

  const updateAddButtonPosition = useCallback(() => {
    const root = rootRef.current;
    if (!showAddButton || !selectionRanges || !root) {
      setAddButtonPosition(null);
      return;
    }
    let rect: DOMRect | null = null;
    const endStick = root.querySelector('[data-selection-anchor="end"]');
    if (endStick) rect = endStick.getBoundingClientRect();
    const activeMarks = root.querySelectorAll('[data-message-active-selection]');
    const lastMark = activeMarks[activeMarks.length - 1];
    if (!rect && lastMark) rect = lastMark.getBoundingClientRect();
    if (!rect) rect = selectionRectRef.current;
    if (!rect) rect = root.getBoundingClientRect();
    const margin = 8;
    const pillWidth = 104;
    const pillHeight = 28;
    const centerX = rect.left + rect.width / 2 - pillWidth / 2;
    const left = Math.max(margin, Math.min(centerX, window.innerWidth - pillWidth - margin));
    const top = Math.max(margin, Math.min(rect.bottom + 6, window.innerHeight - pillHeight - margin));
    setAddButtonPosition({ top, left });
  }, [selectionRanges, showAddButton]);

  useLayoutEffect(() => {
    updateAddButtonPosition();
  }, [updateAddButtonPosition]);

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

  const handleSubmit = (target: CommentTarget = { kind: 'main' }, options?: CommentSubmitOptions) => {
    const trimmed = comment.trim();
    if (!trimmed || !selectionRanges || selectionRanges.length === 0) return;
    const selectedText = composerSelectedText;
    const filePath =
      editingPinned?.segmentKey && editingPinned.segmentKey !== '__cross__' && editingPinned.segmentKey !== 'default'
        ? messageCommentPath(conversationId, messageId, editingPinned.segmentKey)
        : editingPinned
          ? messageCommentPath(conversationId, messageId)
          : filePathForSelection(conversationId, messageId, selectionRanges);
    const primaryRange = selectionRanges[0]!;

    const updatePinnedTarget = (id: string, targetPath: string, resolvedConversationId: string | undefined) => {
      if (!resolvedConversationId) return;
      setPinned((current) => {
        const next = current.map((entry) =>
          entry.id === id ? { ...entry, target: { kind: 'side' as const, conversationId: resolvedConversationId } } : entry,
        );
        writePinnedStore(targetPath, next);
        return next;
      });
    };

    if (editingPinned) {
      const previousTarget = editingPinned.target ?? { kind: 'main' as const };
      const nextStoredTarget =
        target.kind === 'main'
          ? ({ kind: 'main' } as const)
          : target.kind === 'side'
            ? ({ kind: 'side', conversationId: target.conversationId } as const)
            : previousTarget;
      const nextPinned = pinned.map((entry) =>
        entry.id === editingPinned.id ? { ...entry, comment: trimmed, selectedText, target: nextStoredTarget } : entry,
      );
      setPinned(nextPinned);
      writePinnedStore(filePath, nextPinned);
      if (target.kind === 'main' && previousTarget.kind === 'main') {
        window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: { id: editingPinned.id, filePath, line: 0, content: selectedText, comment: trimmed } }));
      } else if (target.kind === 'main') {
        movingIdsRef.current.add(editingPinned.id);
        window.dispatchEvent(new CustomEvent(REMOVE_EVENT, { detail: { id: editingPinned.id } }));
        void dispatchReviewComment(target, parentConversationId, { id: editingPinned.id, filePath, line: 0, content: selectedText, comment: trimmed });
      } else {
        movingIdsRef.current.add(editingPinned.id);
        window.dispatchEvent(new CustomEvent(REMOVE_EVENT, { detail: { id: editingPinned.id } }));
        void dispatchReviewComment(target, parentConversationId, {
          id: editingPinned.id,
          filePath,
          line: 0,
          content: selectedText,
          comment: trimmed,
        }).then((resolvedConversationId) => updatePinnedTarget(editingPinned.id, filePath, resolvedConversationId));
      }
      closeComposer();
      return;
    }

    const id = crypto.randomUUID();
    const initialStoredTarget = target.kind === 'side' ? ({ kind: 'side', conversationId: target.conversationId } as const) : ({ kind: 'main' } as const);
    void dispatchReviewComment(target, parentConversationId, {
      id,
      filePath,
      line: 0,
      content: selectedText,
      comment: trimmed,
      sourceKind: 'message',
      autoSend: Boolean(options?.autoSend),
    }).then((resolvedConversationId) => updatePinnedTarget(id, filePath, resolvedConversationId));
    const pin: PinnedMessageComment = {
      id,
      anchor:
        selectionRanges.length === 1 ? { startChar: primaryRange.startChar, endChar: primaryRange.endChar } : { startChar: 0, endChar: selectedText.length },
      segmentKey: selectionRanges.length === 1 ? primaryRange.segmentKey : '__cross__',
      ranges: selectionRanges,
      selectedText,
      comment: trimmed,
      target: initialStoredTarget,
    };
    const nextPinned = [...pinned, pin];
    setPinned(nextPinned);
    writePinnedStore(filePath, nextPinned);
    closeComposer();
  };

  const handleDelete = () => {
    if (!editingPinned) return;
    const filePath =
      editingPinned.segmentKey === '__cross__' || editingPinned.segmentKey === 'default'
        ? messageCommentPath(conversationId, messageId)
        : messageCommentPath(conversationId, messageId, editingPinned.segmentKey);
    setPinned((current) => {
      const next = current.filter((entry) => entry.id !== editingPinned.id);
      writePinnedStore(filePath, next);
      return next;
    });
    window.dispatchEvent(new CustomEvent(REMOVE_EVENT, { detail: { id: editingPinned.id } }));
    closeComposer();
  };

  return (
    <SegmentRegistrationContext.Provider value={registerSegment}>
      <div ref={rootRef} data-message-selection-root className={styles.root}>
        {children}
        {showAddButton && addButtonPosition
          ? createPortal(
              <button
                type="button"
                data-diff-selection-ui="add"
                aria-label={uiText('chat.comment.on.selection.8af6f4')}
                title={uiText('chat.comment.on.selection.8af6f4')}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  event.stopPropagation();
                  if (selectionRanges?.length) {
                    openComposer(selectionRanges, '', 'new');
                  }
                }}
                className={styles.addButton}
                style={{
                  top: addButtonPosition.top,
                  left: addButtonPosition.left,
                }}
              >
                <Icon name="Plus" size="sm" className={styles.addButtonIcon} />
                <span>{uiText('chat.selection.comment')}</span>
              </button>,
              document.body,
            )
          : null}
        {openCommentId && hasComposerSelection && popoverPosition ? (
          <DiffSelectionCommentPopover
            top={popoverPosition.top}
            left={popoverPosition.left}
            comment={comment}
            editing={Boolean(editingPinned)}
            filePath={currentFilePath}
            line={0}
            parentConversationId={parentConversationId}
            initialTarget={editingPinned?.target}
            onCommentChange={setComment}
            onCancel={closeComposer}
            onSubmit={handleSubmit}
            onDelete={editingPinned ? handleDelete : undefined}
          />
        ) : null}
      </div>
    </SegmentRegistrationContext.Provider>
  );
}
