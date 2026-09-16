import { useSyncExternalStore } from 'react';

/**
 * Lightweight cross-tree registry that lets the text-selection comment popover
 * (which lives in the chat/diff surface) discover the side chats available for
 * the active parent conversation, and request creating a new one — without
 * lifting the side-chats state or wiring a shared context through both trees.
 *
 * The SideChatsPanel is the single publisher (it owns the side-chats state); the
 * popover is a read-only consumer plus a "create new" requester routed back to
 * the panel via `onCreateRequest`.
 */
export interface SideChatTarget {
  id: string;
  title: string;
}

interface SideChatTargetsState {
  /** Parent conversation the published side chats belong to (null when none). */
  parentConversationId: string | null;
  targets: SideChatTarget[];
}

let state: SideChatTargetsState = { parentConversationId: null, targets: [] };
const listeners = new Set<() => void>();
let createRequestHandler: ((parentConversationId: string) => Promise<string | null>) | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

/** Publisher: called by SideChatsPanel to expose its current side chats. */
export function publishSideChatTargets(parentConversationId: string | null, targets: SideChatTarget[]): void {
  const sameParent = state.parentConversationId === parentConversationId;
  const sameTargets = state.targets.length === targets.length && state.targets.every((t, i) => t.id === targets[i]?.id && t.title === targets[i]?.title);
  if (sameParent && sameTargets) return;
  state = { parentConversationId, targets };
  emit();
}

/** Publisher: registers the handler that creates a new side chat and returns its id. */
export function registerSideChatCreateHandler(handler: ((parentConversationId: string) => Promise<string | null>) | null): void {
  createRequestHandler = handler;
}

/** Consumer: creates a new side chat for the given parent, returning its id. */
export async function requestNewSideChat(parentConversationId: string): Promise<string | null> {
  if (!createRequestHandler) return null;
  return createRequestHandler(parentConversationId);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): SideChatTargetsState {
  return state;
}

/** Consumer hook: side chats for `parentConversationId` (empty when it differs). */
export function useSideChatTargets(parentConversationId: string | null): SideChatTarget[] {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  if (!parentConversationId || snapshot.parentConversationId !== parentConversationId) return [];
  return snapshot.targets;
}

/** The active parent conversation that currently has a side-chats panel mounted. */
export function getActiveParentConversationId(): string | null {
  return state.parentConversationId;
}

/** Consumer hook: the active parent conversation id (drives the target picker). */
export function useActiveParentConversationId(): string | null {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return snapshot.parentConversationId;
}

const ADD_EVENT = 'lilka:work:add-review-to-chat';

export interface ReviewCommentDetail {
  id: string;
  filePath: string;
  line: number;
  content: string;
  comment: string;
}

/**
 * Routes a selection comment to the chosen target and dispatches the ADD event
 * with a `targetConversationId`:
 *  - main: no target id (ChatPage delivers to the main/active chat draft).
 *  - side: the side chat's conversation id (its pane picks it up).
 *  - side-new: creates a new side chat first, then targets it. Requires an
 *    active parent conversation; falls back to main when creation is unavailable.
 */
export async function dispatchReviewComment(
  target: { kind: 'main' } | { kind: 'side'; conversationId: string } | { kind: 'side-new' },
  parentConversationId: string | null,
  detail: ReviewCommentDetail,
): Promise<void> {
  let targetConversationId: string | undefined;
  if (target.kind === 'side') {
    targetConversationId = target.conversationId;
  } else if (target.kind === 'side-new' && parentConversationId) {
    targetConversationId = (await requestNewSideChat(parentConversationId)) ?? undefined;
    // The freshly created side chat's pane mounts on the next render; wait two
    // frames so its event listeners are attached before we dispatch the comment.
    if (targetConversationId) await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))));
  }
  window.dispatchEvent(new CustomEvent(ADD_EVENT, { detail: { ...detail, targetConversationId } }));
}
