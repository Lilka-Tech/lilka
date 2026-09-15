import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { DiffSelectionCommentPopover } from '@/client/lilka/features/chat/components/ChangesPanel/DiffSelectionCommentPopover';
import { t as uiText } from '@/client/lilka/i18n';
import {
  computeMessageCommentPopoverPosition,
  isPrintableCommentKey,
  type MessageCommentAnchor,
  normalizeMessageSelection,
  type PinnedMessageComment,
  resolveMarkdownPoint,
  selectionTextFromSource,
} from './markdownSelectionModel';
import { applyMessageHighlights, clearMessageHighlights } from './messageHighlights';

/**
 * Synthetic file path used to reuse the existing `review-comment` attachment for a
 * comment anchored to an agent response. Stable per message so edits/removals match.
 */
export function messageCommentPath(conversationId: string, messageId: string): string {
  return `message:${conversationId}:${messageId}`;
}

const ADD_EVENT = 'lilka:work:add-review-to-chat';
const UPDATE_EVENT = 'lilka:work:update-review-to-chat';
const REMOVE_EVENT = 'lilka:work:remove-review-from-chat';
const ACTIVE_EVENT = 'lilka:message-selection-active';

/**
 * Session-scoped store of pinned message comments keyed by synthetic file path.
 * The layer's `pinned` state is local and lost when the component unmounts (e.g.
 * message list re-render / virtualization), which would drop the persistent
 * highlight even though the underlying `review-comment` attachment still lives in
 * the chat draft. Seeding from — and reconciling into — this store keeps highlights
 * stable across remounts and prevents duplicate pins for the same comment id.
 *
 * Persistence matches the draft attachment lifecycle (session-only): reloading the
 * page clears both, so this store is intentionally in-memory.
 */
const pinnedCommentStore = new Map<string, PinnedMessageComment[]>();

function readPinnedStore(filePath: string): PinnedMessageComment[] {
  return pinnedCommentStore.get(filePath) ?? [];
}

/** Reconciles the session store for `filePath` by comment id (de-duplicated). */
function writePinnedStore(filePath: string, next: PinnedMessageComment[]): void {
  const byId = new Map<string, PinnedMessageComment>();
  for (const entry of next) byId.set(entry.id, entry);
  pinnedCommentStore.set(filePath, [...byId.values()]);
}

/** Test support: clears the in-memory session pin store between test cases. */
export function __resetPinnedCommentStore(): void {
  pinnedCommentStore.clear();
}

export interface MessageSelectionLayerProps {
  /** Markdown source text of the response being wrapped. */
  source: string;
  conversationId: string;
  messageId: string;
  /** The rendered markdown (ResponsePart) to make selectable. */
  children: ReactNode;
  /** Disables selection UI (e.g. while streaming). */
  disabled?: boolean;
}

/**
 * Wraps a rendered agent response, letting the user select a passage and comment on
 * it. Mirrors the diff comment UX (ChangesPanel) but anchors selections to the
 * markdown source via character offsets, and emits the same `review-comment`
 * attachment events consumed by ChatPage.
 */
export function MessageSelectionLayer({ source, conversationId, messageId, children, disabled = false }: MessageSelectionLayerProps) {
  const selectionId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  // Client rect of the last captured selection (see captureSelection), used to
  // anchor the "+" add button after the native range is cleared.
  const selectionRectRef = useRef<DOMRect | null>(null);
  const [selection, setSelection] = useState<MessageCommentAnchor | null>(null);
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const filePath = messageCommentPath(conversationId, messageId);
  // Seed from the session store so a remount re-hydrates existing highlights.
  const [pinned, setPinned] = useState<PinnedMessageComment[]>(() => readPinnedStore(filePath));
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);
  const [addButtonPosition, setAddButtonPosition] = useState<{ top: number; left: number } | null>(null);

  const editingPinned = openCommentId && openCommentId !== 'new' ? (pinned.find((entry) => entry.id === openCommentId) ?? null) : null;
  const composerAnchor = editingPinned?.anchor ?? selection;

  // Keep the session store in sync so remounts re-hydrate the same highlights, and
  // re-seed when the layer is reused for a different message (filePath changes).
  const seededFilePath = useRef(filePath);
  useEffect(() => {
    if (seededFilePath.current !== filePath) {
      seededFilePath.current = filePath;
      setPinned(readPinnedStore(filePath));
      return;
    }
    writePinnedStore(filePath, pinned);
  }, [filePath, pinned]);

  const closeComposer = useCallback(() => {
    setOpenCommentId(null);
    setComment('');
    setSelection(null);
    setPopoverPosition(null);
    setAddButtonPosition(null);
    selectionRectRef.current = null;
    window.getSelection()?.removeAllRanges();
  }, []);

  const captureSelection = useCallback(() => {
    if (disabled) return;
    const nativeSelection = window.getSelection();
    if (!nativeSelection || nativeSelection.isCollapsed || nativeSelection.rangeCount === 0) return;
    const range = nativeSelection.getRangeAt(0);
    const root = rootRef.current;
    if (!root) return;
    const start = resolveMarkdownPoint(range.startContainer, range.startOffset, source, root, 'start');
    const end = resolveMarkdownPoint(range.endContainer, range.endOffset, source, root, 'end');
    if (start === null || end === null) return;
    const normalized = normalizeMessageSelection(source, start, end);
    if (!normalized) return;
    // Capture the selection's client rect *before* clearing the native range, so the
    // "+" button anchors to the selected passage rather than falling back to the
    // whole block. getClientRects() may be empty in headless DOM — tolerate null.
    const rects = range.getClientRects();
    const capturedRect = rects[rects.length - 1] ?? range.getBoundingClientRect() ?? null;
    selectionRectRef.current = capturedRect && (capturedRect.width > 0 || capturedRect.height > 0) ? capturedRect : null;
    window.dispatchEvent(new CustomEvent(ACTIVE_EVENT, { detail: { id: selectionId } }));
    setSelection(normalized);
    setOpenCommentId(null);
    setComment('');
    nativeSelection.removeAllRanges();
  }, [disabled, selectionId, source]);

  const openComposer = useCallback((anchor: MessageCommentAnchor, initialComment = '', commentId: string | null = 'new') => {
    setSelection(anchor);
    setOpenCommentId(commentId);
    setComment(initialComment);
  }, []);

  // Clear on external selection, Escape, and outside pointer — mirrors the diff layer.
  useEffect(() => {
    const clearOnOther = (event: Event) => {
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
      if (target instanceof HTMLElement && target.closest('[data-diff-selection-ui]')) return;
      if (openCommentId) return;
      setSelection(null);
      setPopoverPosition(null);
      setAddButtonPosition(null);
      window.getSelection()?.removeAllRanges();
    };
    window.addEventListener(ACTIVE_EVENT, clearOnOther);
    window.addEventListener('keydown', handleEscape);
    document.addEventListener('pointerdown', handleOutsidePointer);
    return () => {
      window.removeEventListener(ACTIVE_EVENT, clearOnOther);
      window.removeEventListener('keydown', handleEscape);
      document.removeEventListener('pointerdown', handleOutsidePointer);
    };
  }, [closeComposer, openCommentId, selectionId]);

  // Start typing over an active selection to open the composer pre-filled.
  useEffect(() => {
    if (!selection || openCommentId || disabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return;
      if (!isPrintableCommentKey(event)) return;
      event.preventDefault();
      openComposer(selection, event.key, 'new');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled, openCommentId, openComposer, selection]);

  // Re-apply persistent highlights whenever pins or the rendered content change.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    applyMessageHighlights(root, source, pinned, {
      onMarkerClick: (id) => {
        const entry = pinned.find((p) => p.id === id);
        if (entry) openComposer(entry.anchor, entry.comment, entry.id);
      },
      markerLabel: uiText('chat.open.comment.77358d'),
    });
    return () => {
      if (root) clearMessageHighlights(root);
    };
  }, [pinned, source, openComposer]);

  const resolveAnchorRect = useCallback((): DOMRect | null => {
    const root = rootRef.current;
    if (!root) return null;
    if (openCommentId && openCommentId !== 'new') {
      const marker = root.querySelector(`[data-message-comment-id="${openCommentId}"]`);
      if (marker) return marker.getBoundingClientRect();
    }
    const marks = root.querySelectorAll('[data-message-comment-highlight]');
    const last = marks[marks.length - 1];
    if (last) return last.getBoundingClientRect();
    return root.getBoundingClientRect();
  }, [openCommentId]);

  const updatePopoverPosition = useCallback(() => {
    if (!openCommentId || !composerAnchor) {
      setPopoverPosition(null);
      return;
    }
    const rect = resolveAnchorRect();
    setPopoverPosition(rect ? computeMessageCommentPopoverPosition(rect) : null);
  }, [composerAnchor, openCommentId, resolveAnchorRect]);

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

  const showAddButton = Boolean(selection) && !openCommentId && !disabled;

  const updateAddButtonPosition = useCallback(() => {
    const root = rootRef.current;
    if (!showAddButton || !selection || !root) {
      setAddButtonPosition(null);
      return;
    }
    // Anchor to the rect captured at selection time (the native range is cleared on
    // capture). Fall back to a live selection rect, then to the block itself.
    let rect: DOMRect | null = selectionRectRef.current;
    if (!rect) {
      const nativeSelection = window.getSelection();
      if (nativeSelection && nativeSelection.rangeCount > 0) {
        const rects = nativeSelection.getRangeAt(0).getClientRects();
        rect = rects[rects.length - 1] ?? null;
      }
    }
    if (!rect) rect = root.getBoundingClientRect();
    const margin = 8;
    const size = 24;
    const left = Math.max(margin, Math.min(rect.right + 6, window.innerWidth - size - margin));
    const top = Math.max(margin, Math.min(rect.bottom + 4, window.innerHeight - size - margin));
    setAddButtonPosition({ top, left });
  }, [selection, showAddButton]);

  useLayoutEffect(() => {
    updateAddButtonPosition();
  }, [updateAddButtonPosition]);

  const handleSubmit = () => {
    const trimmed = comment.trim();
    if (!trimmed || !composerAnchor) return;
    const selectedText = selectionTextFromSource(source, composerAnchor);

    if (editingPinned) {
      setPinned((current) => current.map((entry) => (entry.id === editingPinned.id ? { ...entry, comment: trimmed, selectedText } : entry)));
      window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: { id: editingPinned.id, filePath, line: 0, content: selectedText, comment: trimmed } }));
      closeComposer();
      return;
    }

    const id = crypto.randomUUID();
    window.dispatchEvent(new CustomEvent(ADD_EVENT, { detail: { id, filePath, line: 0, content: selectedText, comment: trimmed } }));
    setPinned((current) => [...current, { id, anchor: composerAnchor, selectedText, comment: trimmed }]);
    closeComposer();
  };

  const handleDelete = () => {
    if (!editingPinned) return;
    setPinned((current) => current.filter((entry) => entry.id !== editingPinned.id));
    window.dispatchEvent(new CustomEvent(REMOVE_EVENT, { detail: { id: editingPinned.id } }));
    closeComposer();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: captures native text selection across the rendered markdown.
    <div ref={rootRef} data-message-selection-root style={{ position: 'relative', minWidth: 0, maxWidth: '100%' }} onMouseUp={captureSelection}>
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
                if (selection) openComposer(selection, '', 'new');
              }}
              style={{
                position: 'fixed',
                top: addButtonPosition.top,
                left: addButtonPosition.left,
                zIndex: 10000,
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
          )
        : null}
      {openCommentId && composerAnchor && popoverPosition ? (
        <DiffSelectionCommentPopover
          top={popoverPosition.top}
          left={popoverPosition.left}
          comment={comment}
          editing={Boolean(editingPinned)}
          filePath={filePath}
          line={0}
          onCommentChange={setComment}
          onCancel={closeComposer}
          onSubmit={handleSubmit}
          onDelete={editingPinned ? handleDelete : undefined}
        />
      ) : null}
    </div>
  );
}
