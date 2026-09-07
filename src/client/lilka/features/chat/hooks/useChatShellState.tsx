import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';
import type { SidebarView } from '@/client/lilka/components/molecules/SidebarViewToggle';
import type { ConversationStreamAttachmentInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { readStoredChatDrafts, writeStoredChatDrafts, writeStoredSidebarView } from '../chatPageStorage';
import type { ChatComposerAttachment, CommandInvocation } from '../components/ChatComposer';

export type UploadedChatAttachment = ConversationStreamAttachmentInput;

export type PendingInitialSend = {
  conversationId: string;
  text: string;
  attachments?: UploadedChatAttachment[];
  command?: CommandInvocation;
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

export type DraftState = {
  text: string;
  attachments: ChatComposerAttachment[];
};

export type ChatShellContextValue = {
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  isDraftOpen: boolean;
  setIsDraftOpen: (open: boolean) => void;
  activeProjectId: string | null;
  setActiveProjectId: (id: string | null) => void;
  activeAgencyId: string | null;
  setActiveAgencyId: (id: string | null) => void;
  activeAgentId: string | null;
  setActiveAgentId: (id: string | null) => void;
  selectedAgentId: string | null;
  setSelectedAgentId: (id: string | null | ((prev: string | null) => string | null)) => void;
  pendingInitialSend: PendingInitialSend | null;
  setPendingInitialSend: (val: PendingInitialSend | null | ((prev: PendingInitialSend | null) => PendingInitialSend | null)) => void;
  sidebarView: SidebarView;
  setSidebarView: (view: SidebarView) => void;
  newAgencyOpen: boolean;
  setNewAgencyOpen: (open: boolean) => void;
  newAgentOpen: boolean;
  setNewAgentOpen: (open: boolean) => void;
  handleStartDraft: () => void;
  handleInitialSendConsumed: (conversationId: string) => void;
  handleSelectProject: (projectId: string) => void;
  handleOpenAgencyTasks: (agencyId: string) => void;
  handleSelectAgency: (agencyId: string) => void;
  handleSidebarViewChange: (view: SidebarView) => void;
  handleClearProject: () => void;
  handleSelectConversation: (conversationId: string | null) => void;
  handleManageAgent: (agentId: string) => void;
  getDraft: (key: string) => DraftState;
  setDraft: (key: string, text: string, attachments: ChatComposerAttachment[]) => void;
  clearDraft: (key: string) => void;
};

const ChatShellContext = createContext<ChatShellContextValue | null>(null);

export function ChatShellProvider({ children }: { children: ReactNode }) {
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isDraftOpen, setIsDraftOpen] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [previousConversationId, setPreviousConversationId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [pendingInitialSend, setPendingInitialSend] = useState<PendingInitialSend | null>(null);
  const [sidebarView, setSidebarView] = useState<SidebarView>('conversations');
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);
  const [newAgentOpen, setNewAgentOpen] = useState(false);

  const [drafts, setDrafts] = useState<Record<string, DraftState>>(() =>
    Object.fromEntries(Object.entries(readStoredChatDrafts()).map(([key, draft]) => [key, { text: draft.text, attachments: [] }])),
  );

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

  const getDraft = useCallback((key: string) => drafts[key] ?? { text: '', attachments: [] }, [drafts]);

  const setDraft = useCallback((key: string, text: string, attachments: ChatComposerAttachment[]) => {
    setDrafts((prev) => {
      const next = { ...prev, [key]: { text, attachments } };
      writeStoredChatDrafts(
        Object.fromEntries(
          Object.entries(next)
            .filter(([, draft]) => draft.text)
            .map(([id, draft]) => [id, { text: draft.text }]),
        ),
      );
      return next;
    });
  }, []);

  const clearDraft = useCallback((key: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      writeStoredChatDrafts(
        Object.fromEntries(
          Object.entries(next)
            .filter(([, draft]) => draft.text)
            .map(([id, draft]) => [id, { text: draft.text }]),
        ),
      );
      return next;
    });
  }, []);

  return (
    <ChatShellContext.Provider
      value={{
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
        selectedAgentId,
        setSelectedAgentId,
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
        getDraft,
        setDraft,
        clearDraft,
      }}
    >
      {children}
    </ChatShellContext.Provider>
  );
}

export function useChatShellState() {
  const context = useContext(ChatShellContext);
  if (!context) {
    throw new Error('useChatShellState must be used within a ChatShellProvider');
  }
  return context;
}
