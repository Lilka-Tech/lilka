import { useSyncExternalStore } from 'react';

/**
 * Lightweight cross-tree registry that lets the text-selection comment popover
 * (which lives in the chat/diff surface) discover the side chats available for
 * the active parent conversation, and request creating a new one — without
 * lifting the side-chats state or wiring a shared context through both trees.
 *
 * The SubagentsPanel is the single publisher (it owns the subagents state); the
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
let openTabHandler: ((parentConversationId: string, childId: string) => Promise<void>) | null = null;
let panelActivator: ((parentConversationId: string) => void) | null = null;

const pendingCommentsByConversation = new Map<string, ReviewCommentDetail[]>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Publisher: called by SubagentsPanel to expose its current subagents. */
export function publishSideChatTargets(parentConversationId: string | null, targets: SideChatTarget[]): void {
  const sameParent = state.parentConversationId === parentConversationId;
  const sameTargets = state.targets.length === targets.length && state.targets.every((t, i) => t.id === targets[i]?.id && t.title === targets[i]?.title);
  if (sameParent && sameTargets) return;
  state = { parentConversationId, targets };
  emit();
}

/** Publisher: registers the handler that creates a new side chat and returns its id. */
export function registerSideChatCreateHandler(handler: ((parentConversationId: string) => Promise<string | null>) | null): () => void {
  createRequestHandler = handler;
  return () => {
    if (createRequestHandler === handler) createRequestHandler = null;
  };
}

/** Publisher: opens (or activates) an existing side-chat tab before routing a comment. */
export function registerSideChatOpenTabHandler(handler: ((parentConversationId: string, childId: string) => Promise<void>) | null): () => void {
  openTabHandler = handler;
  return () => {
    if (openTabHandler === handler) openTabHandler = null;
  };
}

/** Publisher: reveals the side-chats auxiliary panel for the given parent. */
export function registerSideChatPanelActivator(handler: ((parentConversationId: string) => void) | null): void {
  panelActivator = handler;
}

/** Consumer: creates a new side chat for the given parent, returning its id. */
export async function requestNewSideChat(parentConversationId: string): Promise<string | null> {
  panelActivator?.(parentConversationId);
  if (!(await waitForSideChatHandlers(parentConversationId))) return null;
  return createRequestHandler?.(parentConversationId) ?? null;
}

export async function openSideChat(parentConversationId: string, childId: string): Promise<void> {
  panelActivator?.(parentConversationId);
  if (!(await waitForSideChatHandlers(parentConversationId))) return;
  await openTabHandler?.(parentConversationId, childId);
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
  targetConversationId?: string;
}

/** Queues a comment for a side chat that may not have mounted its listener yet. */
export function enqueuePendingSideChatComment(conversationId: string, detail: ReviewCommentDetail): void {
  const current = pendingCommentsByConversation.get(conversationId) ?? [];
  if (current.some((entry) => entry.id === detail.id)) return;
  pendingCommentsByConversation.set(conversationId, [...current, detail]);
}

/** Drains queued comments for a side chat when its pane mounts. */
export function drainPendingSideChatComments(conversationId: string): ReviewCommentDetail[] {
  const pending = pendingCommentsByConversation.get(conversationId) ?? [];
  pendingCommentsByConversation.delete(conversationId);
  return pending;
}

/** Clears a queued comment after it was delivered live to an already-mounted pane. */
export function ackPendingSideChatComment(conversationId: string, commentId: string): void {
  const pending = pendingCommentsByConversation.get(conversationId);
  if (!pending?.length) return;
  const next = pending.filter((entry) => entry.id !== commentId);
  if (next.length === 0) pendingCommentsByConversation.delete(conversationId);
  else pendingCommentsByConversation.set(conversationId, next);
}

async function waitForSideChatHandlers(parentConversationId: string): Promise<boolean> {
  // The right panel may need to mount after the thread sidebar reveals it.
  for (let frame = 0; frame < 60; frame++) {
    if (state.parentConversationId === parentConversationId && createRequestHandler && openTabHandler) return true;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  return false;
}

async function waitForSideChatPane(): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

/**
 * Routes a selection comment to the chosen target and dispatches the ADD event
 * with a `targetConversationId`:
 *  - main: no target id (ChatPage delivers to the main/active chat draft).
 *  - side: the side chat's conversation id (its pane picks it up).
 *  - side-new: creates a new side chat first, then targets it. Requires an
 *    active parent conversation; does not fall back to main when creation fails.
 */
export async function dispatchReviewComment(
  target: { kind: 'main' } | { kind: 'side'; conversationId: string } | { kind: 'side-new' },
  parentConversationId: string | null,
  detail: ReviewCommentDetail,
): Promise<void> {
  let targetConversationId: string | undefined;

  if (target.kind === 'side') {
    if (parentConversationId) await openSideChat(parentConversationId, target.conversationId);
    targetConversationId = target.conversationId;
    await waitForSideChatPane();
  } else if (target.kind === 'side-new') {
    if (!parentConversationId) return;
    targetConversationId = (await requestNewSideChat(parentConversationId)) ?? undefined;
    if (!targetConversationId) return;
    await waitForSideChatPane();
  }

  const payload = { ...detail, targetConversationId };
  if (targetConversationId) enqueuePendingSideChatComment(targetConversationId, payload);
  window.dispatchEvent(new CustomEvent(ADD_EVENT, { detail: payload }));
}
