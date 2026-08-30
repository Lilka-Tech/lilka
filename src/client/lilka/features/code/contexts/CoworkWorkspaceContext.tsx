import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type ChatComposerAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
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
  selectedConversationId: string | null;
  resolvedConversationId: string | null;
  setResolvedConversationId: (conversationId: string | null) => void;
  taskId: string | null;
  draftAttachments: ChatComposerAttachment[];
  setDraftAttachments: (attachments: ChatComposerAttachment[] | ((prev: ChatComposerAttachment[]) => ChatComposerAttachment[])) => void;
}

const CoworkWorkspaceContext = createContext<CoworkWorkspaceContextValue | null>(null);

export interface CoworkWorkspaceProviderProps {
  projectScope: ProjectScope;
  category: CoworkCategory;
  selectedConversationId: string | null;
  taskId: string | null;
  children: ReactNode;
}

function conversationIdFromSelection(selectedConversationId: string | null, resolvedConversationId: string | null): string | null {
  return selectedConversationId && selectedConversationId.length > 0 ? selectedConversationId : resolvedConversationId;
}

export function CoworkWorkspaceProvider({ projectScope, category, selectedConversationId, taskId, children }: CoworkWorkspaceProviderProps) {
  const [resolvedConversationId, setResolvedConversationId] = useState<string | null>(null);
  const [draftAttachments, setDraftAttachments] = useState<ChatComposerAttachment[]>([]);
  const workspaceSessionKey = buildCoworkWorkspaceSessionKey({
    category,
    taskId,
    conversationId: conversationIdFromSelection(selectedConversationId, resolvedConversationId),
  });
  const previousWorkspaceSessionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!coworkWorkspaceSessionShouldReset(previousWorkspaceSessionKeyRef.current, workspaceSessionKey)) {
      previousWorkspaceSessionKeyRef.current = workspaceSessionKey;
      return;
    }
    previousWorkspaceSessionKeyRef.current = workspaceSessionKey;
    setDraftAttachments([]);
  }, [workspaceSessionKey]);

  useEffect(() => {
    if (selectedConversationId) setResolvedConversationId(selectedConversationId);
  }, [selectedConversationId]);

  const updateAttachments = useCallback(
    (value: ChatComposerAttachment[] | ((prev: ChatComposerAttachment[]) => ChatComposerAttachment[])) => setDraftAttachments(value),
    [],
  );
  const value = useMemo(
    () => ({
      projectScope,
      category,
      selectedConversationId,
      resolvedConversationId,
      setResolvedConversationId,
      taskId,
      draftAttachments,
      setDraftAttachments: updateAttachments,
    }),
    [projectScope, category, selectedConversationId, resolvedConversationId, taskId, draftAttachments, updateAttachments],
  );
  return <CoworkWorkspaceContext.Provider value={value}>{children}</CoworkWorkspaceContext.Provider>;
}

export function useCoworkWorkspace(): CoworkWorkspaceContextValue | null {
  return useContext(CoworkWorkspaceContext);
}

export function useCoworkActiveConversationId(): string | null {
  const cowork = useCoworkWorkspace();
  return cowork?.category === 'chat' ? conversationIdFromSelection(cowork.selectedConversationId, cowork.resolvedConversationId) : null;
}
