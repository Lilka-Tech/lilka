export type SelectionSourceKind = 'diff' | 'message' | 'file' | 'code' | 'line' | 'web' | 'terminal' | 'ui';

export interface SelectionRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ExternalSelectionPayload {
  id: string;
  text: string;
  sourceLabel: string;
  sourceKind: SelectionSourceKind;
  line?: number;
  endLine?: number;
  rect: SelectionRect;
  /** Open the comment popover directly (used by keyboard shortcuts / context menus like Cmd+Shift+L). */
  autoOpenComposer?: boolean;
}

export const EXTERNAL_SELECTION_EVENT = 'lilka:selection-comment:external';
export const EXTERNAL_SELECTION_CLEAR_EVENT = 'lilka:selection-comment:external-clear';
export const SELECTION_COMMENT_ACTIVE_EVENT = 'lilka:selection-comment:active';
export const REVIEW_COMMENT_ADDED_EVENT = 'lilka:chat:review-comment-added';

function dispatchWindowEvent<T>(name: string, detail: T): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  const EventCtor = window.CustomEvent ?? CustomEvent;
  window.dispatchEvent(new EventCtor<T>(name, { detail }));
}

export function publishExternalSelection(payload: ExternalSelectionPayload): void {
  if (typeof window === 'undefined') return;
  const trimmed = payload.text.trim();
  if (!trimmed) {
    clearExternalSelection(payload.id);
    return;
  }
  dispatchWindowEvent<ExternalSelectionPayload>(EXTERNAL_SELECTION_EVENT, { ...payload, text: trimmed });
}

export function clearExternalSelection(id?: string): void {
  dispatchWindowEvent<{ id?: string }>(EXTERNAL_SELECTION_CLEAR_EVENT, { id });
}

export function broadcastSelectionCommentActive(ownerId: string): void {
  dispatchWindowEvent<{ id: string }>(SELECTION_COMMENT_ACTIVE_EVENT, { id: ownerId });
}

const pendingComposerActionById = new Map<string, { autoSend: boolean }>();

export function notifyReviewCommentAdded(detail: { conversationId: string; autoSend?: boolean }): void {
  if (typeof window === 'undefined') return;
  const previous = pendingComposerActionById.get(detail.conversationId);
  pendingComposerActionById.set(detail.conversationId, { autoSend: Boolean(previous?.autoSend || detail.autoSend) });
  dispatchWindowEvent<{ conversationId: string; autoSend?: boolean }>(REVIEW_COMMENT_ADDED_EVENT, detail);
}

export function consumePendingComposerAction(conversationId: string): { autoSend: boolean } | null {
  const pending = pendingComposerActionById.get(conversationId) ?? null;
  if (pending) pendingComposerActionById.delete(conversationId);
  return pending;
}
