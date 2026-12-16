import { useSyncExternalStore } from 'react';
import type { SelectionSourceKind } from './components/SelectionComment/universalSelectionEvents';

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
  /** Parent conversation that is currently active/visible (null when none). */
  parentConversationId: string | null;
  targets: SideChatTarget[];
  /** Per-parent targets so hidden mounted panels remain discoverable from Diff/Chat. */
  targetsByParent: ReadonlyMap<string, SideChatTarget[]>;
  /** True when a side-chat host (SubagentsPanel or panel activator) is mounted. */
  hasSideChatHost: boolean;
}

type SideChatCreateHandler = (parentConversationId: string) => Promise<string | null>;
type SideChatOpenTabHandler = (parentConversationId: string, childId: string) => Promise<void>;
type SideChatPanelActivator = (parentConversationId: string) => void;

const EMPTY_TARGETS: SideChatTarget[] = [];

const targetsByParent = new Map<string, SideChatTarget[]>();
const visibleParents = new Set<string>();
const mountedParents: string[] = [];
const createHandlersByParent = new Map<string, SideChatCreateHandler>();
const openTabHandlersByParent = new Map<string, SideChatOpenTabHandler>();
let defaultCreateHandler: SideChatCreateHandler | null = null;
let defaultOpenTabHandler: SideChatOpenTabHandler | null = null;
const panelActivators = new Set<SideChatPanelActivator>();

let state: SideChatTargetsState = {
  parentConversationId: null,
  targets: EMPTY_TARGETS,
  targetsByParent: new Map(),
  hasSideChatHost: false,
};
const listeners = new Set<() => void>();

const pendingCommentsByConversation = new Map<string, ReviewCommentDetail[]>();

function emit(): void {
  for (const listener of listeners) listener();
}

function sameTargetList(a: SideChatTarget[], b: SideChatTarget[]): boolean {
  return a.length === b.length && a.every((t, i) => t.id === b[i]?.id && t.title === b[i]?.title);
}

function computeActiveParent(): string | null {
  for (let i = mountedParents.length - 1; i >= 0; i -= 1) {
    const id = mountedParents[i];
    if (id && visibleParents.has(id)) return id;
  }
  return mountedParents[mountedParents.length - 1] ?? null;
}

function recomputeState(): void {
  const parentConversationId = computeActiveParent();
  const targets = parentConversationId ? (targetsByParent.get(parentConversationId) ?? EMPTY_TARGETS) : EMPTY_TARGETS;
  const hasSideChatHost = panelActivators.size > 0 || createHandlersByParent.size > 0 || defaultCreateHandler !== null;

  const sameParent = state.parentConversationId === parentConversationId;
  const sameHost = state.hasSideChatHost === hasSideChatHost;
  let sameMap = state.targetsByParent.size === targetsByParent.size;
  if (sameMap) {
    for (const [key, list] of targetsByParent) {
      const prev = state.targetsByParent.get(key);
      if (!prev || !sameTargetList(prev, list)) {
        sameMap = false;
        break;
      }
    }
  }
  if (sameParent && sameHost && sameMap) return;

  state = {
    parentConversationId,
    targets,
    targetsByParent: new Map(targetsByParent),
    hasSideChatHost,
  };
  emit();
}

/** Publisher: called by SubagentsPanel to expose its current subagents. */
export function publishSideChatTargets(parentConversationId: string | null, targets: SideChatTarget[], options?: { visible?: boolean }): void {
  if (parentConversationId === null) {
    targetsByParent.clear();
    visibleParents.clear();
    mountedParents.length = 0;
    recomputeState();
    return;
  }
  targetsByParent.set(parentConversationId, targets);
  if (options?.visible === false) visibleParents.delete(parentConversationId);
  else visibleParents.add(parentConversationId);
  if (!mountedParents.includes(parentConversationId)) mountedParents.push(parentConversationId);
  recomputeState();
}

/** Publisher: removes a single parent's published side chats when its panel unmounts. */
export function unpublishSideChatTargets(parentConversationId: string): void {
  const removed = targetsByParent.delete(parentConversationId);
  visibleParents.delete(parentConversationId);
  const index = mountedParents.indexOf(parentConversationId);
  if (index >= 0) mountedParents.splice(index, 1);
  if (removed || index >= 0) recomputeState();
}

/** Publisher: registers the handler that creates a new side chat and returns its id. */
export function registerSideChatCreateHandler(handler: SideChatCreateHandler | null, parentConversationId?: string): () => void {
  if (parentConversationId) {
    if (handler) createHandlersByParent.set(parentConversationId, handler);
    else createHandlersByParent.delete(parentConversationId);
    recomputeState();
    return () => {
      if (createHandlersByParent.get(parentConversationId) === handler) {
        createHandlersByParent.delete(parentConversationId);
        recomputeState();
      }
    };
  }
  defaultCreateHandler = handler;
  recomputeState();
  return () => {
    if (defaultCreateHandler === handler) {
      defaultCreateHandler = null;
      recomputeState();
    }
  };
}

/** Publisher: opens (or activates) an existing side-chat tab before routing a comment. */
export function registerSideChatOpenTabHandler(handler: SideChatOpenTabHandler | null, parentConversationId?: string): () => void {
  if (parentConversationId) {
    if (handler) openTabHandlersByParent.set(parentConversationId, handler);
    else openTabHandlersByParent.delete(parentConversationId);
    recomputeState();
    return () => {
      if (openTabHandlersByParent.get(parentConversationId) === handler) {
        openTabHandlersByParent.delete(parentConversationId);
        recomputeState();
      }
    };
  }
  defaultOpenTabHandler = handler;
  recomputeState();
  return () => {
    if (defaultOpenTabHandler === handler) {
      defaultOpenTabHandler = null;
      recomputeState();
    }
  };
}

/** Publisher: reveals the side-chats auxiliary panel for the given parent. */
export function registerSideChatPanelActivator(handler: null): void;
export function registerSideChatPanelActivator(handler: SideChatPanelActivator): () => void;
export function registerSideChatPanelActivator(handler: SideChatPanelActivator | null): (() => void) | undefined;
export function registerSideChatPanelActivator(handler: SideChatPanelActivator | null): (() => void) | undefined {
  if (handler === null) {
    panelActivators.clear();
    recomputeState();
    return;
  }
  panelActivators.add(handler);
  recomputeState();
  return () => {
    if (panelActivators.delete(handler)) recomputeState();
  };
}

function activateSideChatPanels(parentConversationId: string): void {
  for (const activate of panelActivators) activate(parentConversationId);
}

/** Consumer: creates a new side chat for the given parent, returning its id. */
export async function requestNewSideChat(parentConversationId: string): Promise<string | null> {
  activateSideChatPanels(parentConversationId);
  if (!(await waitForSideChatHandlers(parentConversationId))) return null;
  const handler = createHandlersByParent.get(parentConversationId) ?? defaultCreateHandler;
  return handler?.(parentConversationId) ?? null;
}

export async function openSideChat(parentConversationId: string, childId: string): Promise<void> {
  activateSideChatPanels(parentConversationId);
  if (!(await waitForSideChatHandlers(parentConversationId))) return;
  const handler = openTabHandlersByParent.get(parentConversationId) ?? defaultOpenTabHandler;
  await handler?.(parentConversationId, childId);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): SideChatTargetsState {
  return state;
}

/** Consumer hook: side chats for `parentConversationId` (empty when none published). */
export function useSideChatTargets(parentConversationId: string | null): SideChatTarget[] {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  if (!parentConversationId) return EMPTY_TARGETS;
  return snapshot.targetsByParent.get(parentConversationId) ?? EMPTY_TARGETS;
}

/** Consumer hook: true when a side-chat host or panel activator is mounted on this surface. */
export function useHasSideChatHost(): boolean {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return snapshot.hasSideChatHost;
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
  sourceKind?: SelectionSourceKind;
  autoSend?: boolean;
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
  // The right panel may need to mount after the thread sidebar or activator reveals it.
  for (let frame = 0; frame < 60; frame++) {
    const hasCreate = createHandlersByParent.has(parentConversationId) || defaultCreateHandler !== null;
    const hasOpen = openTabHandlersByParent.has(parentConversationId) || defaultOpenTabHandler !== null;
    if (hasCreate && hasOpen) return true;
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
): Promise<string | undefined> {
  let targetConversationId: string | undefined;

  if (target.kind === 'side') {
    if (parentConversationId) await openSideChat(parentConversationId, target.conversationId);
    targetConversationId = target.conversationId;
    await waitForSideChatPane();
  } else if (target.kind === 'side-new') {
    if (!parentConversationId) return undefined;
    targetConversationId = (await requestNewSideChat(parentConversationId)) ?? undefined;
    if (!targetConversationId) return undefined;
    await waitForSideChatPane();
  }

  const payload = { ...detail, targetConversationId };
  if (targetConversationId) enqueuePendingSideChatComment(targetConversationId, payload);
  window.dispatchEvent(new CustomEvent(ADD_EVENT, { detail: payload }));
  return targetConversationId;
}
