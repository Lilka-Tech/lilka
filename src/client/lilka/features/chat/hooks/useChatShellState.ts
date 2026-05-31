import { useCallback, useState } from 'react';
import type { SidebarView } from '@/client/lilka/components/molecules/SidebarViewToggle';
import { readStoredSidebarView, writeStoredSidebarView } from '../chatPageStorage';

export type ChatAssistantMode = 'default' | 'turbo';

export type UploadedChatAttachment = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
};

export type PendingInitialSend = {
  conversationId: string;
  text: string;
  attachments?: UploadedChatAttachment[];
};

export type ChatShellSnapshot = {
  activeConversationId: string | null;
  previousConversationId: string | null;
  activeAgencyId: string | null;
  sidebarView: SidebarView;
};

export function applySidebarViewTransition(state: ChatShellSnapshot, nextView: SidebarView): ChatShellSnapshot {
  const next: ChatShellSnapshot = { ...state, sidebarView: nextView };

  if (nextView === 'conversations') {
    if (state.previousConversationId) {
      next.activeConversationId = state.previousConversationId;
    }
    next.activeAgencyId = null;
    next.previousConversationId = null;
    return next;
  }

  if (nextView === 'agencies' || nextView === 'agents') {
    if (state.activeConversationId) {
      next.previousConversationId = state.activeConversationId;
    }
    return next;
  }

  if (nextView === 'projects') {
    next.activeAgencyId = null;
    next.previousConversationId = null;
  }

  return next;
}

export function useChatShellState() {
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isDraftOpen, setIsDraftOpen] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [previousConversationId, setPreviousConversationId] = useState<string | null>(null);
  const [assistantMode, setAssistantMode] = useState<ChatAssistantMode>('default');
  const [pendingInitialSend, setPendingInitialSend] = useState<PendingInitialSend | null>(null);
  const [sidebarView, setSidebarView] = useState<SidebarView>(readStoredSidebarView);
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);
  const [newAgentOpen, setNewAgentOpen] = useState(false);

  const persistSidebarView = useCallback((view: SidebarView) => {
    setSidebarView(view);
    writeStoredSidebarView(view);
  }, []);

  const handleStartDraft = useCallback(() => {
    setIsDraftOpen(true);
    setActiveConversationId(null);
    setActiveAgencyId(null);
    persistSidebarView('conversations');
  }, [persistSidebarView]);

  const handleInitialSendConsumed = useCallback((conversationId: string) => {
    setPendingInitialSend((pending) => (pending?.conversationId === conversationId ? null : pending));
  }, []);

  const handleSelectProject = useCallback((projectId: string) => {
    setIsDraftOpen(false);
    setActiveProjectId(projectId);
    setActiveConversationId(null);
  }, []);

  const handleOpenAgencyTasks = useCallback(
    (agencyId: string) => {
      setIsDraftOpen(false);
      setActiveConversationId(null);
      setActiveAgencyId(agencyId);
      persistSidebarView('agencies');
    },
    [persistSidebarView],
  );

  const handleSelectAgency = useCallback(
    (agencyId: string) => {
      if (activeConversationId) {
        setPreviousConversationId(activeConversationId);
      }
      setActiveAgencyId(agencyId);
    },
    [activeConversationId],
  );

  const handleSidebarViewChange = useCallback(
    (view: SidebarView) => {
      const next = applySidebarViewTransition(
        {
          activeConversationId,
          previousConversationId,
          activeAgencyId,
          sidebarView,
        },
        view,
      );
      setSidebarView(next.sidebarView);
      writeStoredSidebarView(next.sidebarView);
      setActiveConversationId(next.activeConversationId);
      setPreviousConversationId(next.previousConversationId);
      setActiveAgencyId(next.activeAgencyId);
    },
    [activeAgencyId, activeConversationId, previousConversationId, sidebarView],
  );

  const handleClearProject = useCallback(() => {
    setIsDraftOpen(false);
    setActiveProjectId(null);
    setActiveConversationId(null);
  }, []);

  const handleSelectConversation = useCallback((conversationId: string | null) => {
    setIsDraftOpen(false);
    setActiveConversationId(conversationId);
  }, []);

  const handleManageAgent = useCallback(
    (agentId: string) => {
      setActiveAgentId(agentId);
      setActiveAgencyId(null);
      persistSidebarView('agents');
    },
    [persistSidebarView],
  );

  return {
    activeConversationId,
    setActiveConversationId,
    isDraftOpen,
    setIsDraftOpen,
    activeProjectId,
    setActiveProjectId,
    activeAgencyId,
    setActiveAgencyId,
    activeAgentId,
    setActiveAgentId,
    assistantMode,
    setAssistantMode,
    pendingInitialSend,
    setPendingInitialSend,
    sidebarView,
    setSidebarView: persistSidebarView,
    newAgencyOpen,
    setNewAgencyOpen,
    newAgentOpen,
    setNewAgentOpen,
    handleStartDraft,
    handleInitialSendConsumed,
    handleSelectProject,
    handleOpenAgencyTasks,
    handleSelectAgency,
    handleSidebarViewChange,
    handleClearProject,
    handleSelectConversation,
    handleManageAgent,
  };
}
