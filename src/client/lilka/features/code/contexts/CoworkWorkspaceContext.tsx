import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { CommentKey } from '@/client/lilka/features/chat/components/ChangesPanel';
import { type ChatComposerAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
import type { ProjectFileOpenTarget } from '@/client/lilka/features/code/hooks/useProjectFileOverlay';
import {
  buildCoworkWorkspaceSessionKey,
  type CoworkCategory,
  coworkWorkspaceSessionShouldReset,
} from '@/client/lilka/features/code/utils/coworkWorkspaceSession';
import type { ProjectScope } from '@/client/lilka/features/projects/types';

export type { CoworkCategory } from '@/client/lilka/features/code/utils/coworkWorkspaceSession';

export interface CoworkWorkspaceContextValue {
  projectScope: ProjectScope;
  category: CoworkCategory;
  /** Conversation selected in the Cowork list (may be empty string while creating). */
  selectedConversationId: string | null;
  /** Active conversation resolved by CodeChatPanel after agent pick / stream start. */
  resolvedConversationId: string | null;
  setResolvedConversationId: (conversationId: string | null) => void;
  taskId: string | null;
  draftAttachments: ChatComposerAttachment[];
  setDraftAttachments: (attachments: ChatComposerAttachment[] | ((prev: ChatComposerAttachment[]) => ChatComposerAttachment[])) => void;
  focusedCommentKey: CommentKey | null;
  setFocusedCommentKey: (key: CommentKey | null) => void;
  focusedFilePath: string | null;
  focusChangeFile: (path: string) => void;
  clearFocusedChangeFile: () => void;
  activeScopeId: string | null;
  setActiveScopeId: (scopeId: string | null) => void;
  fileBindings: Map<string, ProjectFileOpenTarget>;
  registerFileBinding: (target: ProjectFileOpenTarget) => void;
}

const CoworkWorkspaceContext = createContext<CoworkWorkspaceContextValue | null>(null);

export interface CoworkWorkspaceProviderProps {
  projectScope: ProjectScope;
  category: CoworkCategory;
  selectedConversationId: string | null;
  taskId: string | null;
  initialActiveScopeId?: string | null;
  children: ReactNode;
}

function conversationIdFromSelection(selectedConversationId: string | null, resolvedConversationId: string | null): string | null {
  if (selectedConversationId && selectedConversationId.length > 0) return selectedConversationId;
  return resolvedConversationId;
}

export function CoworkWorkspaceProvider({
  projectScope,
  category,
  selectedConversationId,
  taskId,
  initialActiveScopeId = null,
  children,
}: CoworkWorkspaceProviderProps) {
  const [resolvedConversationId, setResolvedConversationIdState] = useState<string | null>(null);
  const [draftAttachments, setDraftAttachmentsState] = useState<ChatComposerAttachment[]>([]);
  const [focusedCommentKey, setFocusedCommentKey] = useState<CommentKey | null>(null);
  const [focusedFilePath, setFocusedFilePath] = useState<string | null>(null);
  const [activeScopeId, setActiveScopeIdState] = useState<string | null>(initialActiveScopeId);
  const [fileBindings, setFileBindings] = useState<Map<string, ProjectFileOpenTarget>>(() => new Map());

  const setResolvedConversationId = useCallback((conversationId: string | null) => {
    setResolvedConversationIdState(conversationId);
  }, []);

  const focusChangeFile = useCallback((path: string) => {
    setFocusedFilePath(path);
  }, []);

  const clearFocusedChangeFile = useCallback(() => {
    setFocusedFilePath(null);
  }, []);

  const setActiveScopeId = useCallback((scopeId: string | null) => {
    setActiveScopeIdState(scopeId);
  }, []);

  const registerFileBinding = useCallback((target: ProjectFileOpenTarget) => {
    setFileBindings((current) => {
      const next = new Map(current);
      next.set(target.displayAbsolutePath, target);
      return next;
    });
    setActiveScopeIdState(target.scopeId);
  }, []);

  const setDraftAttachments = useCallback((value: ChatComposerAttachment[] | ((prev: ChatComposerAttachment[]) => ChatComposerAttachment[])) => {
    setDraftAttachmentsState(value);
  }, []);

  const activeConversationId = conversationIdFromSelection(selectedConversationId, resolvedConversationId);
  const workspaceSessionKey = buildCoworkWorkspaceSessionKey({
    category,
    taskId,
    conversationId: activeConversationId,
  });
  const previousWorkspaceSessionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialActiveScopeId) setActiveScopeIdState(initialActiveScopeId);
  }, [initialActiveScopeId]);

  useEffect(() => {
    if (!coworkWorkspaceSessionShouldReset(previousWorkspaceSessionKeyRef.current, workspaceSessionKey)) {
      previousWorkspaceSessionKeyRef.current = workspaceSessionKey;
      return;
    }
    previousWorkspaceSessionKeyRef.current = workspaceSessionKey;
    setDraftAttachmentsState([]);
    setFocusedCommentKey(null);
    setFocusedFilePath(null);
    setActiveScopeIdState(null);
    setFileBindings(new Map());
  }, [workspaceSessionKey]);

  useEffect(() => {
    if (selectedConversationId && selectedConversationId.length > 0) {
      setResolvedConversationIdState(selectedConversationId);
    }
  }, [selectedConversationId]);

  const value = useMemo<CoworkWorkspaceContextValue>(
    () => ({
      projectScope,
      category,
      selectedConversationId,
      resolvedConversationId,
      setResolvedConversationId,
      taskId,
      draftAttachments,
      setDraftAttachments,
      focusedCommentKey,
      setFocusedCommentKey,
      focusedFilePath,
      focusChangeFile,
      clearFocusedChangeFile,
      activeScopeId,
      setActiveScopeId,
      fileBindings,
      registerFileBinding,
    }),
    [
      category,
      clearFocusedChangeFile,
      draftAttachments,
      fileBindings,
      focusChangeFile,
      focusedCommentKey,
      focusedFilePath,
      activeScopeId,
      projectScope,
      registerFileBinding,
      resolvedConversationId,
      selectedConversationId,
      setDraftAttachments,
      setResolvedConversationId,
      taskId,
      setActiveScopeId,
    ],
  );

  return <CoworkWorkspaceContext.Provider value={value}>{children}</CoworkWorkspaceContext.Provider>;
}

export function useCoworkWorkspace(): CoworkWorkspaceContextValue | null {
  return useContext(CoworkWorkspaceContext);
}

/** Conversation id for change-scopes lookup: list selection wins, then live chat panel. */
export function useCoworkActiveConversationId(): string | null {
  const cowork = useCoworkWorkspace();
  if (!cowork || cowork.category !== 'chat') return null;
  return conversationIdFromSelection(cowork.selectedConversationId, cowork.resolvedConversationId);
}
