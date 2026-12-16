import { useCallback, useEffect, useId, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import {
  type CommentSubmitOptions,
  type CommentTarget,
  DiffSelectionCommentPopover,
} from '@/client/lilka/features/chat/components/ChangesPanel/DiffSelectionCommentPopover';
import { computeMessageCommentPopoverPosition } from '@/client/lilka/features/chat/components/MessagesList/markdownSelectionModel';
import { dispatchReviewComment, useActiveParentConversationId } from '@/client/lilka/features/chat/sideChatTargets';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './UniversalSelectionCommentLayer.module.css';
import {
  broadcastSelectionCommentActive,
  EXTERNAL_SELECTION_CLEAR_EVENT,
  EXTERNAL_SELECTION_EVENT,
  type ExternalSelectionPayload,
  SELECTION_COMMENT_ACTIVE_EVENT,
  type SelectionRect,
  type SelectionSourceKind,
} from './universalSelectionEvents';

interface ActiveUniversalSelection {
  id: string;
  origin: 'dom' | 'external';
  text: string;
  sourceLabel: string;
  sourceKind: SelectionSourceKind;
  line: number;
  rect: SelectionRect;
}

const MAX_SELECTION_LENGTH = 8_000;
const PILL_WIDTH = 108;
const PILL_HEIGHT = 28;
const VIEWPORT_MARGIN = 8;

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';
const DEDICATED_OWNER_SELECTOR = '[data-diff-selection-ui], [data-selection-comment-owner], .lk-diff-line-row, .monaco-editor, .xterm';

function elementForNode(node: Node | null): Element | null {
  if (!node) return null;
  if (node instanceof Element) return node;
  return node.parentElement;
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest(EDITABLE_SELECTOR));
}

function isOwnedByDedicatedLayer(range: Range): boolean {
  const startEl = elementForNode(range.startContainer);
  const endEl = elementForNode(range.endContainer);
  if (!startEl || !endEl) return true;
  if (isEditableElement(startEl) || isEditableElement(endEl)) return true;
  if (startEl.closest(DEDICATED_OWNER_SELECTOR) || endEl.closest(DEDICATED_OWNER_SELECTOR)) return true;
  // MessageSelectionLayer owns persisted assistant markdown segments.
  // Allow selections outside those segments (user messages, tool payloads, logs, etc.).
  const startSegment = startEl.closest('[data-message-selection-segment]');
  const endSegment = endEl.closest('[data-message-selection-segment]');
  if (startSegment && endSegment && startSegment.closest('[data-message-selection-root]') === endSegment.closest('[data-message-selection-root]')) {
    return true;
  }
  return false;
}

function normalizeSourceKind(raw: string | null): SelectionSourceKind {
  switch (raw) {
    case 'diff':
    case 'message':
    case 'file':
    case 'code':
    case 'line':
    case 'web':
    case 'terminal':
    case 'ui':
      return raw;
    default:
      return 'ui';
  }
}

function resolveDomSourceContext(node: Node | null): { sourceLabel: string; sourceKind: SelectionSourceKind; line: number } {
  const startEl = elementForNode(node);
  if (!startEl) return { sourceLabel: uiText('chat.selection.defaultSource'), sourceKind: 'ui', line: 0 };

  const lineHost = startEl.closest<HTMLElement>('[data-selection-line]');
  const parsedLine = lineHost ? Number.parseInt(lineHost.dataset.selectionLine ?? '0', 10) : 0;
  const line = Number.isFinite(parsedLine) && parsedLine > 0 ? parsedLine : 0;

  const explicit = startEl.closest<HTMLElement>('[data-selection-source]');
  const explicitLabel = explicit?.dataset.selectionSource?.trim();
  if (explicit && explicitLabel) {
    return {
      sourceLabel: explicitLabel,
      sourceKind: normalizeSourceKind(explicit.dataset.selectionSourceKind ?? null),
      line,
    };
  }

  const workSurface = startEl.closest<HTMLElement>('[data-work-surface]');
  const surfaceKind = workSurface?.dataset.workSurface;
  if (surfaceKind === 'chat') return { sourceLabel: 'Chat', sourceKind: 'message', line };
  if (surfaceKind === 'subagents') return { sourceLabel: uiText('subagents.title'), sourceKind: 'message', line };
  if (surfaceKind === 'agency') return { sourceLabel: uiText('lines.list.heading'), sourceKind: 'line', line };
  if (surfaceKind === 'browser') return { sourceLabel: uiText('components.browser.d4fd11'), sourceKind: 'web', line };
  if (surfaceKind === 'terminal') return { sourceLabel: uiText('projects.review.terminal'), sourceKind: 'terminal', line };

  const landmark = startEl.closest<HTMLElement>(
    'section[aria-label], main[aria-label], aside[aria-label], [role="dialog"][aria-label], [role="region"][aria-label]',
  );
  const landmarkLabel = landmark?.getAttribute('aria-label')?.trim();
  if (landmarkLabel) {
    return { sourceLabel: landmarkLabel, sourceKind: 'ui', line };
  }

  return { sourceLabel: uiText('chat.selection.defaultSource'), sourceKind: 'ui', line };
}

function readSelectionRect(range: Range): SelectionRect | null {
  const rects = typeof range.getClientRects === 'function' ? [...range.getClientRects()].filter((item) => item.width > 0 || item.height > 0) : [];
  const target = rects.at(-1) ?? range.getBoundingClientRect();
  if (!target) return null;
  if (target.width === 0 && target.height === 0 && target.left === 0 && target.top === 0) return null;
  return {
    left: target.left,
    top: target.top,
    right: target.right,
    bottom: target.bottom,
    width: target.width,
    height: target.height,
  };
}

function computePillPosition(rect: SelectionRect): { top: number; left: number } {
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
  const centerX = rect.left + rect.width / 2 - PILL_WIDTH / 2;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(centerX, viewportWidth - PILL_WIDTH - VIEWPORT_MARGIN));
  const below = rect.bottom + 6;
  const fitsBelow = below + PILL_HEIGHT + VIEWPORT_MARGIN <= viewportHeight;
  const top = fitsBelow
    ? Math.max(VIEWPORT_MARGIN, below)
    : Math.max(VIEWPORT_MARGIN, Math.min(rect.top - PILL_HEIGHT - 6, viewportHeight - PILL_HEIGHT - VIEWPORT_MARGIN));
  return { top, left };
}

export function UniversalSelectionCommentLayer({ parentConversationId }: { parentConversationId?: string | null }) {
  const layerId = useId();
  const activeParentFromStore = useActiveParentConversationId();
  const resolvedParentConversationId = parentConversationId ?? activeParentFromStore;

  const [selection, setSelection] = useState<ActiveUniversalSelection | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [pillPosition, setPillPosition] = useState<{ top: number; left: number } | null>(null);
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);

  const clearAll = useCallback((clearNativeSelection = false) => {
    setSelection(null);
    setComposerOpen(false);
    setComment('');
    setPillPosition(null);
    setPopoverPosition(null);
    if (clearNativeSelection) window.getSelection()?.removeAllRanges();
  }, []);

  const captureDomSelection = useCallback(() => {
    const nativeSelection = window.getSelection();
    if (!nativeSelection || nativeSelection.isCollapsed || nativeSelection.rangeCount === 0) return;
    const text = nativeSelection.toString().trim();
    if (!text) return;
    const range = nativeSelection.getRangeAt(0);
    if (isOwnedByDedicatedLayer(range)) return;
    const rect = readSelectionRect(range);
    if (!rect) return;
    const { sourceLabel, sourceKind, line } = resolveDomSourceContext(range.commonAncestorContainer ?? range.startContainer);
    broadcastSelectionCommentActive(layerId);
    setSelection({
      id: `dom:${layerId}`,
      origin: 'dom',
      text: text.slice(0, MAX_SELECTION_LENGTH),
      sourceLabel,
      sourceKind,
      line,
      rect,
    });
    setComposerOpen(false);
    setComment('');
  }, [layerId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleCapture = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        captureDomSelection();
      }, 10);
    };
    const onMouseUp = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-diff-selection-ui]')) return;
      scheduleCapture();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!event.shiftKey && event.key !== 'Shift' && !event.key.startsWith('Arrow')) return;
      const target = event.target;
      if (target instanceof Element && (target.closest('[data-diff-selection-ui]') || isEditableElement(target))) return;
      scheduleCapture();
    };
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('keyup', onKeyUp);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('keyup', onKeyUp);
    };
  }, [captureDomSelection]);

  useEffect(() => {
    const onExternalSelection = (event: Event) => {
      const detail = (event as CustomEvent<ExternalSelectionPayload>).detail;
      if (!detail?.text?.trim()) return;
      broadcastSelectionCommentActive(layerId);
      setSelection({
        id: detail.id,
        origin: 'external',
        text: detail.text.trim().slice(0, MAX_SELECTION_LENGTH),
        sourceLabel: detail.sourceLabel || uiText('chat.selection.defaultSource'),
        sourceKind: detail.sourceKind ?? 'ui',
        line: detail.line && detail.line > 0 ? detail.line : 0,
        rect: detail.rect,
      });
      setComposerOpen(Boolean(detail.autoOpenComposer));
      setComment('');
    };
    const onExternalClear = (event: Event) => {
      const targetId = (event as CustomEvent<{ id?: string }>).detail?.id;
      setSelection((current) => {
        if (!current || current.origin !== 'external') return current;
        if (targetId && current.id !== targetId) return current;
        // Keep the selection alive while the user is typing a comment in the popover.
        if (composerOpen) return current;
        return null;
      });
    };
    const onOtherSelectionActive = (event: Event) => {
      const activeOwnerId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (activeOwnerId === layerId) return;
      clearAll(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      clearAll(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-diff-selection-ui]')) return;
      if (composerOpen) return;
      setSelection(null);
      setPillPosition(null);
    };
    const onSelectionChange = () => {
      if (composerOpen) return;
      setSelection((current) => {
        if (!current || current.origin !== 'dom') return current;
        const nativeSelection = window.getSelection();
        if (!nativeSelection || nativeSelection.isCollapsed || !nativeSelection.toString().trim()) return null;
        return current;
      });
    };

    window.addEventListener(EXTERNAL_SELECTION_EVENT, onExternalSelection);
    window.addEventListener(EXTERNAL_SELECTION_CLEAR_EVENT, onExternalClear);
    window.addEventListener(SELECTION_COMMENT_ACTIVE_EVENT, onOtherSelectionActive);
    window.addEventListener('lilka:diff-selection-active', onOtherSelectionActive);
    window.addEventListener('lilka:message-selection-active', onOtherSelectionActive);
    window.addEventListener('keydown', onEscape);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      window.removeEventListener(EXTERNAL_SELECTION_EVENT, onExternalSelection);
      window.removeEventListener(EXTERNAL_SELECTION_CLEAR_EVENT, onExternalClear);
      window.removeEventListener(SELECTION_COMMENT_ACTIVE_EVENT, onOtherSelectionActive);
      window.removeEventListener('lilka:diff-selection-active', onOtherSelectionActive);
      window.removeEventListener('lilka:message-selection-active', onOtherSelectionActive);
      window.removeEventListener('keydown', onEscape);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [clearAll, composerOpen, layerId]);

  useLayoutEffect(() => {
    if (!selection) {
      setPillPosition(null);
      setPopoverPosition(null);
      return;
    }
    if (composerOpen) {
      setPillPosition(null);
      setPopoverPosition(computeMessageCommentPopoverPosition(selection.rect as DOMRect));
    } else {
      setPopoverPosition(null);
      setPillPosition(computePillPosition(selection.rect));
    }
  }, [composerOpen, selection]);

  const handleSubmit = useCallback(
    (target: CommentTarget = { kind: 'main' }, options?: CommentSubmitOptions) => {
      const trimmed = comment.trim();
      if (!trimmed || !selection) return;
      const id = crypto.randomUUID();
      void dispatchReviewComment(target, resolvedParentConversationId, {
        id,
        filePath: selection.sourceLabel,
        line: selection.line,
        content: selection.text,
        comment: trimmed,
        sourceKind: selection.sourceKind,
        autoSend: Boolean(options?.autoSend),
      });
      clearAll(true);
    },
    [clearAll, comment, resolvedParentConversationId, selection],
  );

  if (!selection) return null;

  return (
    <>
      {!composerOpen && pillPosition
        ? createPortal(
            <button
              type="button"
              data-diff-selection-ui="add"
              data-universal-selection-pill="true"
              aria-label={uiText('chat.comment.on.selection.8af6f4')}
              title={uiText('chat.comment.on.selection.8af6f4')}
              onPointerDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
              onClick={(event) => {
                event.stopPropagation();
                setComposerOpen(true);
              }}
              className={styles.addButton}
              style={{ top: pillPosition.top, left: pillPosition.left }}
            >
              <Icon name="Plus" size="sm" className={styles.addButtonIcon} />
              <span>{uiText('chat.selection.comment')}</span>
            </button>,
            document.body,
          )
        : null}

      {composerOpen && popoverPosition ? (
        <DiffSelectionCommentPopover
          top={popoverPosition.top}
          left={popoverPosition.left}
          comment={comment}
          editing={false}
          filePath={selection.sourceLabel}
          line={selection.line}
          selectedPreview={selection.text}
          sourceKind={selection.sourceKind}
          parentConversationId={resolvedParentConversationId}
          onCommentChange={setComment}
          onCancel={() => clearAll(false)}
          onSubmit={handleSubmit}
        />
      ) : null}
    </>
  );
}
