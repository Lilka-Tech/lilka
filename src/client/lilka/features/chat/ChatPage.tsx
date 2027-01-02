import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { isBuiltInChatAgent, resolveChatAgentSelection } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { GlobalWorkspaceNotice } from '@/client/lilka/components/molecules/GlobalWorkspaceNotice';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { StreamingIndicator } from '@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator';
import { useAppToast } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg/UserMsg';
import { WorkspaceShellOrFrame } from '@/client/lilka/components/shells/WorkspaceShell';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { resolveLocalApiUrl } from '@/client/lilka/config';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useBackground } from '@/client/lilka/features/appearance/backgrounds/BackgroundContext';
import { resolveBackgroundActivity } from '@/client/lilka/features/appearance/backgrounds/resolveBackgroundActivity';
import { GoalBar } from '@/client/lilka/features/chat/components/GoalBar';
import { UniversalSelectionCommentLayer } from '@/client/lilka/features/chat/components/SelectionComment/UniversalSelectionCommentLayer';
import { notifyReviewCommentAdded, type SelectionSourceKind } from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';
import { parseGoalSlashCommand } from '@/client/lilka/features/chat/goalCommand';
import { publishConversationSubagents } from '@/client/lilka/features/chat/subagentTargets';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { ConversationActivity } from '@/client/lilka/features/conversation-debugger';
import { useActiveProjectWork } from '@/client/lilka/features/projects/contexts/ActiveProjectWorkContext';
import { projectHasGitWorkspace } from '@/client/lilka/features/projects/projectGitWorkspace';
import { projectSyncOrchestrator } from '@/client/lilka/features/projects/sync/ProjectSyncOrchestrator';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { ResizableWorkSidePanel } from '@/client/lilka/features/projects/views/ResizableWorkSidePanel';
import { ThreadAccessPanel } from '@/client/lilka/features/projects/views/ThreadAccessPanel';
import { useOpenWorkPanel } from '@/client/lilka/features/projects/views/workAuxiliaryNavigation';
import { useWorkConversationIndexHost } from '@/client/lilka/features/projects/views/workConversationIndexHostContext';
import { lilkagentSettingsPath } from '@/client/lilka/features/settings/settings-navigation';
import { WorkshopImportDialog } from '@/client/lilka/features/workshop/WorkshopImportDialog';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useAcpWarmSession } from '@/client/lilka/hooks/useAcpWarmSession';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { useSharedGenerationActivity } from '@/client/lilka/hooks/useSharedGenerationActivity';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_CHAT_EVENT } from '@/client/lilka/lib/events';
import { projectLinesPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { SubagentState } from '@/client/lilka/types';
import { getPrimaryAcpProvider, isAcpAgent, shouldExposeAcpOptionsInChat, shouldWarmAcpInChat } from '@/client/lilka/utils/agentPresentation';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { ConversationStreamAttachmentInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { useWorkspaceSurfaceActive } from '../projects/contexts/WorkspaceSurfaceActivityContext';
import styles from './ChatPage.module.css';
import { CHAT_CONTENT_MAX_WIDTH } from './chatLayout';
import { AgencyConversationExecutionPanel } from './components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel';
import type { ChatAction } from './components/ChatActionsMenu';
import { ChatComposer, type ChatComposerAttachment, type CommandInvocation } from './components/ChatComposer';
import { type ChatCategory, ChatContextNav } from './components/ChatContextNav/ChatContextNav';
import { type ActiveConversationMenuOptions, ChatConversationList, ChatSidebar, LOCAL_DRAFT_CONVERSATION_ID } from './components/ChatSidebar';
import { ClosedRunInput } from './components/ClosedRunInput';
import { ConversationWorkspacePicker } from './components/ConversationWorkspacePicker/ConversationWorkspacePicker';
import { ImportChatMarkdownDialog, type ImportChatMarkdownPayload } from './components/ImportChatMarkdownDialog';
import { MessagesList } from './components/MessagesList';
import { RenameDialog } from './components/RenameDialog';
import { ShareDialog } from './components/ShareDialog';
import { resolveChatContextUsage } from './contextUsagePresentation';
import { resolveChatContextWindow } from './contextWindowPresentation';
import { pickPreferredConversation } from './conversationPresentation';
import { type PendingInitialSend, useChatShellState } from './hooks/useChatShellState';
import { useConversationRouteSelection } from './hooks/useConversationRouteSelection';
import { useUnreadCompletions } from './hooks/useUnreadCompletions';
import { ensureProjectOpeningConversation, resolveProjectOpeningIntent, shouldBindProjectConversation } from './projectOpeningConversation';
import { resolveLinkedConversation, shouldWaitForLinkedConversation } from './resolve-linked-conversation';
import { uploadAttachments } from './uploadAttachments';

const mainClassName = 'flex-1 flex flex-col min-w-0 min-height-0';
const paneChromeClassName = 'flex-1 flex flex-col min-h-0 min-w-0 relative';
const emptyStateClassName = 'flex-1 flex flex-col items-center justify-center gap-3.5 p-8';

/** Persisted width of the chat conversation index when docked in the right side panel. */
const CHAT_INDEX_PANEL_WIDTH_KEY = 'lilka:work:chatIndexPanelWidth';

type ChatAgent = {
  id: string;
  name: string;
  description?: string | null;
  type?: string;
  acpProvider?: {
    id: string;
    name: string;
    command: string;
    args?: string[];
    envData?: Record<string, string> | null;
  } | null;
  model?: {
    provider?: { name?: string } | null;
    inputModalities?: string[] | null;
    contextWindow?: number | null;
  } | null;
  toolCallPermissions?: Array<{
    kind: string;
    advisorAgentId?: string | null;
  }>;
  executionSequence?: Array<{
    type: string;
    id: string;
    name: string;
    command?: string;
    provider?: { id: string; name: string } | null;
  }>;
};
type ChatAgency = {
  id: string;
  name: string;
  description?: string | null;
  steps?: { name: string; agent?: { name?: string | null } | null }[];
};

type ClientConversationListItem = Omit<ConversationListItemResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};

type ClientConversationResponse = Omit<ConversationResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};

const CHAT_REFERENCE_DATA_STALE_TIME_MS = 30_000;

function titleFromPrompt(text: string, attachments: ChatComposerAttachment[]): string {
  const firstLine = text
    .trim()
    .split('\n')
    .find((line) => line.trim().length > 0)
    ?.trim();
  const firstAttachment = attachments[0];
  const attachmentLabel = firstAttachment?.name;
  const title = firstLine || attachmentLabel || uiText('chat.new.conversation.09adc6');
  return title.length > 64 ? `${title.slice(0, 61)}...` : title;
}
function titleSourceFromPrompt(text: string): string {
  const goalCommand = parseGoalSlashCommand(text);
  return goalCommand?.kind === 'start' ? goalCommand.objective : text;
}

/** Maps live StreamUiSubagent[] (from streaming state) to the panel's Map<string, SubagentState>. */
function toSubagentStateMap(subagents: import('@/client/lilka/utils/stream-event-state').StreamUiSubagent[]): Map<string, SubagentState> {
  const map = new Map<string, SubagentState>();
  for (const subagent of subagents) {
    map.set(subagent.id, {
      id: subagent.id,
      depth: subagent.depth,
      role: subagent.role,
      text: subagent.text,
      status: subagent.status,
      toolCalls: subagent.toolCalls.map((toolCall) => ({
        toolName: toolCall.name,
        args: toolCall.input,
        status: 'done' as const,
      })),
      dialogue: subagent.dialogue.map((entry) => ({
        questionId: entry.questionId,
        question: entry.question,
        context: entry.context,
        answer: entry.answer,
        status: entry.status,
      })),
    });
  }
  return map;
}
export interface ChatFirstSendInterceptPayload {
  text: string;
  attachments: ChatComposerAttachment[];
  command?: CommandInvocation;
  agentId: string;
  resumeSend: (overrideAgentId?: string) => Promise<void>;
}

export interface ChatDraftSenderInput {
  agentId: string;
  text: string;
  attachments?: ChatComposerAttachment[];
  command?: CommandInvocation;
}

export type ChatDraftSender = (input: ChatDraftSenderInput) => Promise<void>;

export interface ChatPageProps {
  projectScope?: ProjectScope | null;
  hideContextNav?: boolean;
  /** Parent {@link ProjectWorkPage} already wraps the work layout in {@link WorkspaceShell}. */
  embeddedInWorkShell?: boolean;
  category?: ChatCategory;
  sidebarHeader?: ReactNode;
  openInLocalDraft?: boolean;
  /**
   * Minimalist Home chat mode: hides project chrome, notices, tabs and agent picker,
   * always starts in a fresh draft targeting the global `lilkagent`, and centers the
   * composer when empty.
   */
  homeMode?: boolean;
  /** Optional gate run before creating a new conversation from the empty composer. Return true to pause sending. */
  onInterceptFirstSend?: (payload: ChatFirstSendInterceptPayload) => boolean | Promise<boolean>;
  /** Registers a live draft-send callback so parents (like Home onboarding) can resume sending even after remount. */
  onReadyDraftSender?: (sender: ChatDraftSender | null) => void;
  /** Optional replacement pane rendered inside the draft area (e.g., Home in-chat onboarding thread). */
  emptyMainOverride?: ReactNode;
  /** Optional intro/welcome content rendered above the live composer inside an empty draft. */
  emptyThreadHeader?: ReactNode;
  /** Optional default title for the local draft thread and its created conversation (e.g. intro thread). */
  defaultDraftTitle?: string;
  /** Called when the user navigates to an existing conversation or starts a fresh draft. */
  onResetEmptyOverride?: () => void;
  /**
   * Which edge hosts the conversation index. `'left'` (default) keeps the
   * legacy {@link ChatSidebar} shell on the left. `'right'` docks the shell-less
   * {@link ChatConversationList} in the resizable work side panel on the right.
   * `'external'` portals the shell-less list into the Work right-panel's
   * `conversations` section (see {@link useWorkConversationIndexHost}) so it
   * lives inside the "Visão do painel lateral" panel rather than a separate
   * {@link SidebarSlide}.
   */
  conversationListPlacement?: 'left' | 'right' | 'external';
}

export function ChatPage({
  projectScope = null,
  hideContextNav = false,
  embeddedInWorkShell = false,
  category,
  sidebarHeader,
  openInLocalDraft = false,
  homeMode = false,
  onInterceptFirstSend,
  onReadyDraftSender,
  emptyMainOverride,
  emptyThreadHeader,
  defaultDraftTitle,
  onResetEmptyOverride,
  conversationListPlacement = 'left',
}: ChatPageProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [shareConversationId, setShareConversationId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleteConversationTarget, setDeleteConversationTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [importChatOpen, setImportChatOpen] = useState(false);
  const [importChatError, setImportChatError] = useState<string | null>(null);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [importAgentOpen, setImportAgentOpen] = useState(false);
  const pendingRowExportRef = useRef<{
    conversationId: string;
    action: ChatAction;
  } | null>(null);
  const [activeConversationMenu, setActiveConversationMenu] = useState<ActiveConversationMenuOptions>({});
  const [activityConversationId, setActivityConversationId] = useState<string | null>(null);
  const [activityFocusMessageId, setActivityFocusMessageId] = useState<string | null>(null);
  const activePaneMenuRef = useRef<((action: ChatAction) => void) | null>(null);
  const [internalChatCategory, setInternalChatCategory] = useState<ChatCategory>('all');
  const chatCategory = category ?? internalChatCategory;
  const { chatSidebarHidden, workLeftSidebarHidden } = useWorkspaceChrome();
  const conversationIndexHost = useWorkConversationIndexHost();
  const openWorkPanel = useOpenWorkPanel(projectScope?.projectId ?? null);
  const externalIndexHostEl = conversationListPlacement === 'external' ? (conversationIndexHost?.hostEl ?? null) : null;
  // Inside the project work layout (hideContextNav), the unified left-sidebar
  // toggle owns visibility; standalone chat keeps its own chatSidebarHidden.
  // `external` placement lives inside the right panel's conversations section —
  // its visibility is governed by that section's toggle, never by a left toggle.
  const leftSidebarHidden = homeMode ? false : conversationListPlacement === 'external' ? false : hideContextNav ? workLeftSidebarHidden : chatSidebarHidden;
  const {
    activeConversationId,
    setActiveConversationId: setShellActiveConversationId,
    isDraftOpen,
    setIsDraftOpen,
    selectedAgentId,
    setSelectedAgentId,
    pendingInitialSend,
    setPendingInitialSend,
    handleInitialSendConsumed,
    handleStartDraft: startShellDraft,
    getDraft,
    setDraft,
    clearDraft,
  } = useChatShellState();
  // Optimistic transcript shown the instant the user sends the FIRST message of a
  // new conversation, so their message and a "preparing" indicator appear with zero
  // delay — before the create round-trip and the ActiveChatPane mount complete.
  const [optimisticSend, setOptimisticSend] = useState<{
    text: string;
    attachments: ChatComposerAttachment[];
    agentId: string | null;
  } | null>(null);
  const [createdConversation, setCreatedConversation] = useState<ClientConversationListItem | null>(null);
  const completedProjectOpeningRef = useRef<string | null>(null);
  const [failedAgentBinding, setFailedAgentBinding] = useState<string | null>(null);
  const projectOpeningIntent = projectScope
    ? resolveProjectOpeningIntent(
        projectScope.projectId,
        (location.state as { newProjectConversation?: string } | null)?.newProjectConversation ?? null,
        location.key,
      )
    : null;
  const setActiveConversationId = useConversationRouteSelection(setShellActiveConversationId);
  const [draftStartedAt, setDraftStartedAt] = useState<Date | null>(() => (openInLocalDraft || homeMode ? new Date() : null));
  const draftScopeKey = homeMode ? 'home' : (projectScope?.projectId ?? 'global');
  const previousDraftScopeRef = useRef(draftScopeKey);
  useEffect(() => {
    if (previousDraftScopeRef.current !== draftScopeKey) {
      previousDraftScopeRef.current = draftScopeKey;
      setDraftStartedAt(openInLocalDraft || homeMode ? new Date() : null);
    }
  }, [draftScopeKey, homeMode, openInLocalDraft]);
  useEffect(() => {
    if (isDraftOpen) {
      setDraftStartedAt((current) => current ?? new Date());
    }
  }, [isDraftOpen]);

  const handleStartDraft = useCallback(() => {
    onResetEmptyOverride?.();
    setDraftStartedAt((current) => current ?? new Date());
    startShellDraft();
    setActiveConversationId(null, { replace: false });
  }, [onResetEmptyOverride, setActiveConversationId, startShellDraft]);
  const handleSelectConversation = useCallback(
    (id: string | null) => {
      if (id === LOCAL_DRAFT_CONVERSATION_ID) {
        handleStartDraft();
        return;
      }
      onResetEmptyOverride?.();
      if (pendingRowExportRef.current?.conversationId !== id) pendingRowExportRef.current = null;
      setIsDraftOpen(false);
      if (id && id === activeConversationId && activityConversationId === id) {
        setActivityConversationId(null);
        return;
      }
      if (id !== activeConversationId) setActivityConversationId(null);
      setActiveConversationId(id, { replace: false });
    },
    [activeConversationId, activityConversationId, handleStartDraft, onResetEmptyOverride, setActiveConversationId, setIsDraftOpen],
  );
  const previousConversationParam = useRef<string | null>(null);
  useEffect(() => {
    const resolveDraftId = () => (isDraftOpen || !activeConversationId ? 'new' : activeConversationId);

    const handleReviewComment = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          id?: string;
          filePath?: string;
          line?: number;
          content?: string;
          comment?: string;
          sourceKind?: SelectionSourceKind;
          autoSend?: boolean;
          targetConversationId?: string;
        }>
      ).detail;
      if (!detail?.filePath || !detail.comment) return;
      // Comments routed to a specific side chat are handled by that side chat's
      // pane; the main chat only takes untargeted comments.
      if (detail.targetConversationId) return;
      const draftId = resolveDraftId();
      const current = getDraft(draftId);
      setDraft(draftId, current.text, [
        ...current.attachments,
        {
          kind: 'review-comment',
          id: detail.id ?? crypto.randomUUID(),
          filePath: detail.filePath,
          line: detail.line ?? 0,
          selectedText: detail.content ?? '',
          comment: detail.comment,
          sourceKind: detail.sourceKind,
        },
      ]);
      if (!activeConversationId) setIsDraftOpen(true);
      notifyReviewCommentAdded({
        conversationId: draftId,
        autoSend: Boolean(detail.autoSend),
      });
    };

    const handleReviewCommentUpdate = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          id?: string;
          filePath?: string;
          line?: number;
          content?: string;
          comment?: string;
        }>
      ).detail;
      if (!detail?.id || !detail.filePath || !detail.comment) return;
      const filePath = detail.filePath;
      const comment = detail.comment;
      const draftId = resolveDraftId();
      const current = getDraft(draftId);
      setDraft(
        draftId,
        current.text,
        current.attachments.map((attachment) =>
          attachment.kind === 'review-comment' && attachment.id === detail.id
            ? {
                ...attachment,
                filePath,
                line: detail.line ?? attachment.line,
                selectedText: detail.content ?? attachment.selectedText,
                comment,
              }
            : attachment,
        ),
      );
    };

    const handleReviewCommentRemove = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string }>).detail;
      if (!detail?.id) return;
      const draftId = resolveDraftId();
      const current = getDraft(draftId);
      setDraft(
        draftId,
        current.text,
        current.attachments.filter((attachment) => attachment.kind !== 'review-comment' || attachment.id !== detail.id),
      );
    };

    window.addEventListener('lilka:work:add-review-to-chat', handleReviewComment);
    window.addEventListener('lilka:work:update-review-to-chat', handleReviewCommentUpdate);
    window.addEventListener('lilka:work:remove-review-from-chat', handleReviewCommentRemove);
    return () => {
      window.removeEventListener('lilka:work:add-review-to-chat', handleReviewComment);
      window.removeEventListener('lilka:work:update-review-to-chat', handleReviewCommentUpdate);
      window.removeEventListener('lilka:work:remove-review-from-chat', handleReviewCommentRemove);
    };
  }, [activeConversationId, getDraft, isDraftOpen, setDraft, setIsDraftOpen]);
  const isWorkspaceSurfaceActive = useWorkspaceSurfaceActive();
  const { publish: publishActiveWork } = useActiveProjectWork();
  const {
    conversations: globalConversations,
    create,
    importMarkdown,
    update,
    remove,
    isLoading: isLoadingGlobalConversations,
    isFetching: isFetchingGlobal,
    error: globalConversationsError,
  } = useConversations({
    surface: 'chat',
    scope: homeMode ? 'home' : 'all',
    enabled: !projectScope && isWorkspaceSurfaceActive,
  });
  const {
    conversations: projectScopedConversations,
    isLoading: isLoadingProjectConversations,
    isFetching: isFetchingProject,
    error: projectConversationsError,
  } = useProjectConversations(projectScope?.projectId);
  const isLoadingSidebarConversations = projectScope ? isLoadingProjectConversations : isLoadingGlobalConversations;
  const isFetchingConversations = projectScope ? isFetchingProject : isFetchingGlobal;
  const conversationsError = projectScope ? projectConversationsError : globalConversationsError;
  const toast = useAppToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    enabled: isWorkspaceSurfaceActive,
    staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS,
  });
  const agents = useMemo(() => {
    // System agents are internal hook engines and are never chat targets.
    const globalAgents = ((agentsQuery.data ?? []) as ChatAgent[]).filter((agent) => agent.type !== 'system');
    const directAcpAgents = globalAgents.filter((agent) => agent.type === 'acp_direct');
    if (homeMode) {
      const globalLilkagent =
        globalAgents.find(
          (agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase() && !(agent as { scopeProjectId?: string | null }).scopeProjectId,
        ) ?? globalAgents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase());
      return globalLilkagent ? [globalLilkagent] : globalAgents.filter((agent) => agent.type !== 'acp_direct');
    }
    if (!projectScope) return globalAgents;
    const projectAgents = projectScope.linkedAgents as ChatAgent[];
    const seen = new Set(projectAgents.map((agent) => agent.id));
    return [...projectAgents, ...directAcpAgents.filter((agent) => !seen.has(agent.id))];
  }, [agentsQuery.data, homeMode, projectScope]);
  useEffect(() => {
    if (!projectScope && agentsQuery.isLoading) return;
    setSelectedAgentId((current) => {
      if (homeMode) {
        const next = agents[0]?.id ?? null;
        return next === current ? current : next;
      }
      const next = resolveChatAgentSelection(agents, current);
      return next === current ? current : next;
    });
  }, [agents, agentsQuery.isLoading, homeMode, projectScope, setSelectedAgentId]);
  const utils = trpc.useUtils();
  const handleOpenLilkagentSettings = useCallback(() => {
    navigate(lilkagentSettingsPath());
  }, [navigate]);

  const handleManageAgent = useCallback(
    (agentId: string) => {
      const target = agents.find((agent) => agent.id === agentId);
      if (target?.type === 'acp_direct') {
        navigate('/console/providers/acp');
        return;
      }
      if (homeMode) {
        navigate(lilkagentSettingsPath());
        return;
      }
      navigate(
        projectScope ? `/projects/${projectScope.projectId}/harness/resources/agents/${encodeURIComponent(agentId)}/identity` : '/console/intelligence/catalog',
      );
    },
    [agents, homeMode, navigate, projectScope],
  );
  const agentSetupActions = useMemo(
    () => ({
      onCreateAgent: () => setNewAgentOpen(true),
      onImportAgent: projectScope ? () => setImportAgentOpen(true) : undefined,
    }),
    [projectScope],
  );
  const handleAgentCreated = useCallback(
    (agentId: string) => {
      setSelectedAgentId(agentId);
      setNewAgentOpen(false);
      toast.success(uiText('agents.agent.created.1fabf1'));
      void utils.agentRouter.queryAgents.invalidate();
    },
    [setSelectedAgentId, toast, utils.agentRouter.queryAgents],
  );
  const handleAgentImported = useCallback(
    (agentId: string) => {
      setSelectedAgentId(agentId);
      setImportAgentOpen(false);
      toast.success(uiText('chat.agent.imported.29443c'));
      void utils.agentRouter.queryAgents.invalidate();
    },
    [setSelectedAgentId, toast, utils.agentRouter.queryAgents],
  );

  const agencies = useMemo(() => {
    if (projectScope) return projectScope.linkedAgencies as ChatAgency[];
    return [];
  }, [projectScope]);

  const scopedChatConversations = useMemo(
    () =>
      projectScopedConversations.filter(
        (conversation) => (conversation.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT && conversation.kind !== ConversationKind.AGENCY,
      ) as unknown as ClientConversationListItem[],
    [projectScopedConversations],
  );
  const typedAllConversations = useMemo(
    () =>
      (projectScope
        ? scopedChatConversations
        : (globalConversations as unknown as ClientConversationListItem[]).filter(
            (conversation) => conversation.kind !== ConversationKind.AGENCY,
          )) as ClientConversationListItem[],
    [projectScope, scopedChatConversations, globalConversations],
  );
  const linkedConversationQueryEnabled = Boolean(
    activeConversationId &&
      !typedAllConversations.some((conversation) => conversation.id === activeConversationId) &&
      createdConversation?.id !== activeConversationId,
  );
  const linkedConversationQuery = trpc.conversationRouter.queryConversationById.useQuery(
    { id: activeConversationId ?? '' },
    { enabled: linkedConversationQueryEnabled, retry: false },
  );
  const linkedConversation = resolveLinkedConversation(activeConversationId, projectScope?.projectId, linkedConversationQuery.data);
  const waitingForLinkedConversation = shouldWaitForLinkedConversation({
    activeId: activeConversationId,
    routeId: searchParams.get('conversation'),
    enabled: linkedConversationQueryEnabled,
    pending: linkedConversationQuery.isPending,
    fetching: linkedConversationQuery.isFetching,
  });
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string }>();
    for (const agent of agents) map.set(`agent:${agent.id}`, { name: agent.name });
    for (const agency of agencies) map.set(`agency:${agency.id}`, { name: agency.name });
    return map;
  }, [agencies, agents]);

  // Legacy archived rows remain visible in the normal index; no data migration is needed.
  const canSettleConversations = Boolean(projectScope || homeMode);
  const categoryCounts = useMemo(
    () => ({
      all: typedAllConversations.length,
      'by-agent': typedAllConversations.length,
    }),
    [typedAllConversations],
  );
  const filteredConversations = typedAllConversations;
  const conversations = typedAllConversations;
  const activeConversations = useMemo(
    () => (canSettleConversations ? conversations.filter((conversation) => !conversation.settled) : conversations),
    [canSettleConversations, conversations],
  );
  const conversationIds = useMemo(() => conversations.map((conversation) => conversation.id), [conversations]);
  const generatingConversationIds = useSharedGenerationActivity(conversationIds, isWorkspaceSurfaceActive);

  const unreadConversationIds = useUnreadCompletions(generatingConversationIds, activeConversationId, isWorkspaceSurfaceActive);

  useEffect(() => {
    if (!activeConversationId || !projectScope) return;
    const activeConversation = projectScopedConversations.find((conversation) => conversation.id === activeConversationId);
    if (activeConversation?.kind !== ConversationKind.AGENCY) return;
    navigate(projectLinesPath(projectScope.projectId, activeConversation.targetId ?? undefined));
    setActiveConversationId(null);
  }, [activeConversationId, navigate, projectScope, projectScopedConversations, setActiveConversationId]);

  useEffect(() => {
    const conversationId = searchParams.get('conversation');
    const agentId = searchParams.get('agent');
    const agencyId = searchParams.get('agency');
    const nextParams = new URLSearchParams(searchParams);
    let changed = false;

    if (conversationId) {
      setActiveConversationId(conversationId);
      setIsDraftOpen(false);
    } else if (previousConversationParam.current && !agentId && !agencyId) {
      setActiveConversationId(null);
      setIsDraftOpen(true);
    }
    previousConversationParam.current = conversationId;
    if (agentId) {
      setSelectedAgentId(agentId);
      setIsDraftOpen(true);
      setActiveConversationId(null);
      nextParams.delete('agent');
      nextParams.delete('conversation');
      changed = true;
    }
    if (agencyId && !projectScope) {
      nextParams.delete('agency');
      changed = true;
    }
    if (changed) setSearchParams(nextParams, { replace: true });
  }, [projectScope, searchParams, setActiveConversationId, setIsDraftOpen, setSearchParams, setSelectedAgentId]);

  const isProjectOpening = Boolean(
    openInLocalDraft &&
      isWorkspaceSurfaceActive &&
      projectScope &&
      projectOpeningIntent &&
      !searchParams.has('conversation') &&
      !searchParams.has('agent') &&
      completedProjectOpeningRef.current !== projectOpeningIntent,
  );
  useEffect(() => {
    if (searchParams.has('conversation') && projectOpeningIntent) completedProjectOpeningRef.current = projectOpeningIntent;
    if (!isProjectOpening || !projectScope || !projectOpeningIntent) return;
    // Opening a project presents a LOCAL draft — never a persisted conversation.
    // Eagerly creating a server-side conversation here left behind empty,
    // message-less "Nova conversa" rows every time the project was reopened.
    // The real conversation is now created lazily on the first message send
    // (see `startAgentConversation`), so an abandoned draft leaves no trace.
    completedProjectOpeningRef.current = projectOpeningIntent;
    setShellActiveConversationId(null);
    setIsDraftOpen(true);
  }, [isProjectOpening, projectOpeningIntent, projectScope, searchParams, setIsDraftOpen, setShellActiveConversationId]);

  const homeOpeningInitializedRef = useRef(false);
  useEffect(() => {
    if (!homeMode || homeOpeningInitializedRef.current) return;
    homeOpeningInitializedRef.current = true;
    if (searchParams.has('conversation')) return;
    setShellActiveConversationId(null);
    setIsDraftOpen(true);
  }, [homeMode, searchParams, setIsDraftOpen, setShellActiveConversationId]);

  // Auto-select the most recent conversation that already has content; otherwise open a draft.
  useEffect(() => {
    if (openInLocalDraft || homeMode || searchParams.has('conversation')) return;
    if (!activeConversationId && !isDraftOpen && activeConversations.length > 0) {
      const preferred = pickPreferredConversation(activeConversations);
      if (preferred) {
        setActiveConversationId(preferred.id);
        return;
      }
      setIsDraftOpen(true);
    }
  }, [activeConversations, activeConversationId, isDraftOpen, openInLocalDraft, homeMode, searchParams, setActiveConversationId, setIsDraftOpen]);

  // If the selected conversation disappears (deleted, filtered, or project changed), fall back.
  useEffect(() => {
    // A fresh project opening owns selection until its persisted conversation arrives.
    if (openInLocalDraft && projectScope && !searchParams.has('conversation')) return;
    if (isFetchingConversations || conversationsError) return;
    if (!activeConversationId || waitingForLinkedConversation) return;

    if (linkedConversation) return;
    if (typedAllConversations.find((c) => c.id === activeConversationId) || createdConversation?.id === activeConversationId) return;

    const rawConversation = projectScope
      ? projectScopedConversations.find((conversation) => conversation.id === activeConversationId)
      : (globalConversations as unknown as ClientConversationListItem[]).find((conversation) => conversation.id === activeConversationId);

    if (rawConversation?.kind === ConversationKind.AGENCY && projectScope) {
      navigate(projectLinesPath(projectScope.projectId, rawConversation.targetId ?? undefined));
      setActiveConversationId(null);
      return;
    }

    const preferred = pickPreferredConversation(activeConversations);
    if (preferred) {
      setActiveConversationId(preferred.id);
      return;
    }
    setActiveConversationId(null);
    setIsDraftOpen(true);
  }, [
    activeConversationId,
    activeConversations,
    createdConversation,
    globalConversations,
    conversationsError,
    typedAllConversations,
    linkedConversation,
    waitingForLinkedConversation,
    isFetchingConversations,
    navigate,
    projectScope,
    openInLocalDraft,
    searchParams,
    projectScopedConversations,
    setActiveConversationId,
    setIsDraftOpen,
  ]);

  useEffect(() => {
    if (createdConversation && conversations.some((conversation) => conversation.id === createdConversation.id)) setCreatedConversation(null);
  }, [conversations, createdConversation]);
  const active = isDraftOpen
    ? null
    : (typedAllConversations.find((c) => c.id === activeConversationId) ??
      (createdConversation?.id === activeConversationId ? createdConversation : null) ??
      (linkedConversation as unknown as ClientConversationListItem | null));
  const activeKind = active?.kind;
  const activeTargetId = active?.targetId;
  useEffect(() => {
    if (!isWorkspaceSurfaceActive) return;
    publishActiveWork(
      'work',
      projectScope && active?.projectId === projectScope.projectId && !isDraftOpen && active.id === activeConversationId ? { conversationId: active.id } : null,
    );
  }, [active, activeConversationId, isDraftOpen, isWorkspaceSurfaceActive, projectScope, publishActiveWork]);
  useEffect(() => {
    if (!projectScope || !active || !shouldBindProjectConversation(active, projectScope.projectId) || failedAgentBinding === active.id) return;
    const agentId = resolveChatAgentSelection(agents, selectedAgentId);
    const agent = agents.find((candidate) => candidate.id === agentId);
    if (!agent) return;
    let disposed = false;
    void ensureProjectOpeningConversation(projectScope.projectId, `bind:${active.id}:${agent.id}`, () =>
      trpcClient.conversationRouter.updateConversation.mutate({
        id: active.id,
        targetId: agent.id,
        targetName: agent.name,
      }),
    )
      .then((result) => {
        if (disposed) return;
        const next = result as Awaited<ReturnType<typeof trpcClient.conversationRouter.updateConversation.mutate>>;
        utils.conversationRouter.queryConversationById.setData({ id: active.id }, next);
        utils.conversationRouter.queryConversations.setData({ projectId: projectScope.projectId }, (previous) =>
          previous?.map((conversation) =>
            conversation.id === active.id
              ? {
                  ...conversation,
                  targetId: agent.id,
                  targetName: agent.name,
                }
              : conversation,
          ),
        );
        setCreatedConversation((current) => (current?.id === active.id ? { ...current, targetId: agent.id, targetName: agent.name } : current));
        projectSyncOrchestrator.markDirtyAndSchedule(projectScope.projectId);
      })
      .catch((error) => {
        if (!disposed) {
          setFailedAgentBinding(active.id);
          toast.error(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      disposed = true;
    };
  }, [active, agents, failedAgentBinding, projectScope, selectedAgentId, toast, utils]);

  useEffect(() => {
    if (activeKind === ConversationKind.AGENT && activeTargetId) {
      setSelectedAgentId(activeTargetId);
    }
  }, [activeKind, activeTargetId, setSelectedAgentId]);

  // Shared by `EmptyState` and the "quick agent" side-quest composer in
  // `ActiveChatPane` (03.7): both create a fresh AGENT conversation and hand
  // off the first message via `pendingInitialSend`.
  const startAgentConversation = useCallback(
    async (
      agentId: string,
      text: string,
      attachments: ChatComposerAttachment[],
      command?: CommandInvocation,
      draftAcpOptions?: Record<string, unknown> | null,
    ) => {
      const selectedAgent = agents.find((agent) => agent.id === agentId) ?? null;
      if (!selectedAgent) {
        toast.error(uiText('chat.the.selected.agent.is.unavailable.c765fe'));
        return;
      }

      const uploaded = await uploadAttachments(attachments, toast.error);
      if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) return;
      if (uploaded.length < attachments.length) {
        toast.info(
          uiText('chat.attachment.s.failed.to.upload.a10a5e', {
            value0: attachments.length - uploaded.length,
          }),
        );
      }

      const next = await create.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId: selectedAgent.id,
        targetName: selectedAgent.name,
        title: defaultDraftTitle ?? titleFromPrompt(text, attachments),
        ...(projectScope ? { projectId: projectScope.projectId } : {}),
      });

      const hasDraftAcpOptions = Boolean(draftAcpOptions && Object.keys(draftAcpOptions).length > 0);
      if (hasDraftAcpOptions && draftAcpOptions) {
        try {
          await update.mutateAsync({
            id: next.id,
            acpOptions: draftAcpOptions,
          });
        } catch (error) {
          console.error('Failed to persist draft ACP options:', error);
        }
      }

      setCreatedConversation({
        ...(next as unknown as ClientConversationListItem),
        ...(hasDraftAcpOptions && draftAcpOptions ? { acpOptions: draftAcpOptions } : {}),
      });
      setPendingInitialSend({
        conversationId: next.id,
        text,
        attachments: uploaded.length > 0 ? uploaded : undefined,
        command,
      });
      setDraftStartedAt(null);
      setIsDraftOpen(false);
      setActiveConversationId(next.id);
    },
    [agents, create, defaultDraftTitle, projectScope, setActiveConversationId, setIsDraftOpen, setPendingInitialSend, toast, update],
  );

  const handleStartDraftSend = useCallback(
    async (
      text: string,
      attachments: ChatComposerAttachment[],
      target?: AgentAgencyPickerValue | null,
      command?: CommandInvocation,
      draftAcpOptions?: Record<string, unknown> | null,
    ) => {
      if (!target || target.kind !== 'agent') {
        toast.error(uiText('chat.choose.an.agent.to.start.the.conversation.9842d3'));
        return;
      }
      await startAgentConversation(target.id, text, attachments, command, draftAcpOptions);
    },
    [toast, startAgentConversation],
  );

  useEffect(() => {
    if (!onReadyDraftSender) return;
    onReadyDraftSender(async ({ agentId, text, attachments = [], command }) => {
      const effectiveAgentId = agentId || selectedAgentId || agents[0]?.id || '';
      if (!effectiveAgentId) {
        toast.error(uiText('chat.choose.an.agent.to.start.the.conversation.9842d3'));
        return;
      }
      if (text.trim() || attachments.length > 0) {
        setOptimisticSend({
          text: text.trim(),
          attachments,
          agentId: effectiveAgentId,
        });
      }
      try {
        await startAgentConversation(effectiveAgentId, text, attachments, command);
        clearDraft('new');
      } catch (error) {
        setOptimisticSend(null);
        throw error;
      }
    });
    return () => {
      onReadyDraftSender(null);
    };
  }, [agents, clearDraft, onReadyDraftSender, selectedAgentId, startAgentConversation, toast]);

  const handleStartAgentDraft = useCallback(() => {
    handleStartDraft();
  }, [handleStartDraft]);

  useEffect(() => {
    const onNewChat = () => {
      handleStartDraft();
      if (projectScope) {
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.delete('conversation');
            next.delete('task');
            return next;
          },
          { replace: true },
        );
      }
    };
    window.addEventListener(WORK_NEW_CHAT_EVENT, onNewChat);
    return () => window.removeEventListener(WORK_NEW_CHAT_EVENT, onNewChat);
  }, [handleStartDraft, projectScope, setSearchParams]);

  const handleSettleConversation = useCallback(
    (conversationId: string, nextSettled: boolean, options?: { reselectIfDraft?: boolean }) => {
      const wasActive = activeConversationId === conversationId;
      const queryInput = projectScope ? { projectId: projectScope.projectId } : homeMode ? { scope: 'home' as const } : {};
      utils.conversationRouter.queryConversations.setData(queryInput, (previous) =>
        previous?.map((conversation) => (conversation.id === conversationId ? { ...conversation, settled: nextSettled } : conversation)),
      );
      utils.conversationRouter.queryConversationById.setData({ id: conversationId }, (previous) =>
        previous ? { ...previous, settled: nextSettled } : previous,
      );

      if (nextSettled && wasActive) {
        setActiveConversationId(null, { replace: true });
        setIsDraftOpen(true);
      } else if (!nextSettled && options?.reselectIfDraft) {
        handleSelectConversation(conversationId);
      }

      update.mutate(
        { id: conversationId, settled: nextSettled },
        {
          onSuccess: () => {
            if (nextSettled) {
              toast.info(uiText('chat.settle.toast'), {
                action: {
                  label: uiText('chat.settle.undo'),
                  onClick: () =>
                    handleSettleConversation(conversationId, false, {
                      reselectIfDraft: wasActive,
                    }),
                },
              });
            } else {
              toast.info(uiText('chat.unsettle.toast'));
            }
          },
          onError: (err) => {
            void utils.conversationRouter.queryConversations.invalidate();
            void utils.conversationRouter.queryConversationById.invalidate({
              id: conversationId,
            });
            toast.error(err.message ?? uiText('chat.settle.error'));
          },
        },
      );
    },
    [
      activeConversationId,
      handleSelectConversation,
      homeMode,
      projectScope,
      setActiveConversationId,
      setIsDraftOpen,
      toast,
      update,
      utils.conversationRouter.queryConversationById,
      utils.conversationRouter.queryConversations,
    ],
  );

  // Row actions always target the selected row. Inactive exports wait for its pane to load.
  const handleSidebarConversationAction = useCallback(
    (conversationId: string, action: 'share' | 'rename' | 'delete' | ChatAction) => {
      if (conversationId === LOCAL_DRAFT_CONVERSATION_ID) {
        if (action === 'delete') {
          setDraftStartedAt(null);
          clearDraft('new');
          setIsDraftOpen(false);
          const fallback = pickPreferredConversation(activeConversations);
          if (fallback) setActiveConversationId(fallback.id, { replace: true });
        }
        return;
      }
      if (action === 'copy-id') {
        void navigator.clipboard?.writeText(conversationId).then(
          () => toast.success(uiText('chat.copyIdSuccess')),
          () => toast.error(uiText('common.copyError')),
        );
        return;
      }
      if (action === 'settle' || action === 'unsettle') {
        handleSettleConversation(conversationId, action === 'settle');
        return;
      }
      if (action === 'manage-agent') {
        const target = typedAllConversations.find((conversation) => conversation.id === conversationId);
        if (target?.targetId) handleManageAgent(target.targetId);
        return;
      }
      if (action === 'inspect') {
        if (conversationId !== activeConversationId) handleSelectConversation(conversationId);
        setActivityConversationId(conversationId);
        return;
      }
      if (action === 'export-json' || action === 'export-md') {
        if (conversationId === activeConversationId) activePaneMenuRef.current?.(action);
        else {
          pendingRowExportRef.current = { conversationId, action };
          handleSelectConversation(conversationId);
        }
        return;
      }
      if (action === 'share') {
        setShareConversationId(conversationId);
        return;
      }
      if (action === 'rename') {
        const target = typedAllConversations.find((conversation) => conversation.id === conversationId);
        setRenameError(null);
        setRenameTarget({ id: conversationId, title: target?.title ?? '' });
        return;
      }
      const target = typedAllConversations.find((conversation) => conversation.id === conversationId);
      const title = target?.title?.trim() || conversationId;
      setDeleteConversationTarget({ id: conversationId, title });
    },
    [
      activeConversationId,
      activeConversations,
      clearDraft,
      handleManageAgent,
      handleSelectConversation,
      handleSettleConversation,
      setActiveConversationId,
      setIsDraftOpen,
      toast,
      typedAllConversations,
    ],
  );

  const handleDeleteConversation = useCallback(() => {
    const target = deleteConversationTarget;
    if (!target) return;
    setDeleteConversationTarget(null);
    remove.mutate(
      { id: target.id },
      {
        onSuccess: () => {
          if (activeConversationId === target.id) setActiveConversationId(null);
          toast.info(uiText('chat.conversation.deleted.057296'));
        },
        onError: (err) => toast.error(err.message ?? uiText('chat.could.not.delete.the.conversation.466186')),
      },
    );
  }, [activeConversationId, deleteConversationTarget, remove, setActiveConversationId, toast]);

  const handleImportMarkdownConfirm = useCallback(
    (payload: ImportChatMarkdownPayload) => {
      setImportChatError(null);
      importMarkdown.mutate(
        {
          markdown: payload.markdown,
          filename: payload.filename ?? undefined,
          title: payload.title,
          targetId: payload.targetId,
          targetName: payload.targetName,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          ...(projectScope ? { projectId: projectScope.projectId } : {}),
        },
        {
          onSuccess: (created) => {
            setImportChatOpen(false);
            setImportChatError(null);
            setCreatedConversation(created as unknown as ClientConversationListItem);
            handleSelectConversation(created.id);
            toast.success(uiText('chat.importMarkdown.success'));
          },
          onError: (err) => {
            setImportChatError(err.message ?? uiText('chat.importMarkdown.errorFailed'));
          },
        },
      );
    },
    [handleSelectConversation, importMarkdown, projectScope, toast],
  );

  const handleRenameConfirm = (nextTitle: string) => {
    if (!renameTarget) return;
    setRenameError(null);
    update.mutate(
      { id: renameTarget.id, title: nextTitle },
      {
        onSuccess: () => {
          setRenameTarget(null);
          toast.success(uiText('chat.conversation.renamed.937495'));
        },
        onError: (err) => setRenameError(err.message ?? uiText('chat.could.not.rename.371508')),
      },
    );
  };

  const handleRegisterActivePaneMenu = useCallback(
    (handler: ((action: ChatAction) => void) | null, options: ActiveConversationMenuOptions) => {
      activePaneMenuRef.current = handler;
      const pending = pendingRowExportRef.current;
      if (handler && pending?.conversationId === activeConversationId) {
        pendingRowExportRef.current = null;
        handler(pending.action);
      }
      setActiveConversationMenu((previous) => {
        if (!handler) {
          return previous.canManageAgent === undefined && previous.canInspect === undefined ? previous : {};
        }
        if (previous.canManageAgent === options.canManageAgent && previous.canInspect === options.canInspect) {
          return previous;
        }
        return options;
      });
    },
    [activeConversationId],
  );

  // Determine which sidebar to render
  const renderSidebar = () => {
    const newDraftData = getDraft('new');
    const draftAgentId = resolveChatAgentSelection(agents, selectedAgentId);
    const draftAgent = agents.find((agent) => agent.id === draftAgentId) ?? null;
    const showDraftInList = Boolean(isDraftOpen || draftStartedAt);
    const localDraftRow: ConversationListItemResponse | null = showDraftInList
      ? {
          id: LOCAL_DRAFT_CONVERSATION_ID as never,
          title:
            defaultDraftTitle ??
            (newDraftData.text.trim() || newDraftData.attachments.length > 0
              ? titleFromPrompt(newDraftData.text, newDraftData.attachments)
              : uiText('work.newThread')),
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          targetId: draftAgent?.id ?? null,
          targetName: draftAgent?.name ?? null,
          projectId: projectScope?.projectId ?? null,
          createdAt: draftStartedAt ?? new Date(),
          updatedAt: draftStartedAt ?? new Date(),
        }
      : null;
    const sidebarConversations = localDraftRow
      ? [localDraftRow, ...(filteredConversations as unknown as ConversationListItemResponse[])]
      : (filteredConversations as unknown as ConversationListItemResponse[]);

    // One prop set drives both lateralities: the left `ChatSidebar` shell and
    // the shell-less `ChatConversationList` docked in the right side panel.
    const listProps = {
      isLoadingInitial: isLoadingSidebarConversations && sidebarConversations.length === 0,
      hideEmptyState: homeMode && !showDraftInList,
      settleEnabled: canSettleConversations,
      conversations: sidebarConversations,
      generatingConversationIds,
      unreadConversationIds,
      activeId: isDraftOpen ? LOCAL_DRAFT_CONVERSATION_ID : activeConversationId,
      onSelect: handleSelectConversation,
      onNewConversation: handleStartAgentDraft,
      onImportConversation: homeMode
        ? undefined
        : () => {
            setImportChatError(null);
            setImportChatOpen(true);
          },
      onConversationAction: handleSidebarConversationAction,
      activeConversationMenu: {
        ...activeConversationMenu,
        canInspect: Boolean(projectScope?.projectId),
      },
      targetIdentity,
      groupByAgent: chatCategory === 'by-agent',
      header: sidebarHeader,
      renderThreadChildren: projectScope
        ? (conversationId: string) => (
            <ThreadAccessPanel
              conversationId={conversationId}
              generatingConversationIds={generatingConversationIds}
              onSelectConversation={handleSelectConversation}
              onOpenTask={(agencyId, taskId) => {
                const next = new URLSearchParams(searchParams);
                next.set('view', 'agencies');
                next.set('agency', agencyId);
                next.set('task', taskId);
                setSearchParams(next, { replace: false });
                openWorkPanel('tasks');
              }}
            />
          )
        : undefined,
      onOpenRelatedTask: projectScope
        ? (conversation: ConversationListItemResponse) => {
            if (!conversation.linkedTaskId || !conversation.targetId) return;
            const next = new URLSearchParams(searchParams);
            next.set('view', 'agencies');
            next.set('agency', String(conversation.targetId));
            next.set('task', String(conversation.linkedTaskId));
            setSearchParams(next, { replace: false });
            openWorkPanel('tasks');
          }
        : undefined,
      onOpenRelatedDiff:
        projectScope && projectHasGitWorkspace(projectScope.project)
          ? (conversation: ConversationListItemResponse) => {
              handleSelectConversation(conversation.id);
              openWorkPanel('changes');
            }
          : undefined,
    };
    if (conversationListPlacement === 'right' || conversationListPlacement === 'external') {
      // Shell-less body rendered inside the resizable right side panel. The
      // list itself is a flex column (header + scrolling list + footer); wrap
      // it so it fills the panel height and exposes a navigation landmark.
      const body = <ChatConversationList {...listProps} />;
      // `external`: the Work right panel already provides the `nav` landmark
      // (the conversations section host); portal the bare list into it so the
      // conversation state stays owned by this single ChatPage instance.
      if (conversationListPlacement === 'external') {
        return externalIndexHostEl ? createPortal(body, externalIndexHostEl) : null;
      }
      return (
        <ResizableWorkSidePanel resizeAriaLabel={uiText('work.resizeThreadsPanel')} storageKey={CHAT_INDEX_PANEL_WIDTH_KEY}>
          <Stack as="nav" aria-label={uiText('work.threads')} data-chat-conversation-index className={styles.fillNav}>
            {body}
          </Stack>
        </ResizableWorkSidePanel>
      );
    }
    return <ChatSidebar {...listProps} />;
  };

  // Determine which main pane to render
  const renderMainPane = () => {
    if (isProjectOpening || (shouldBindProjectConversation(active, projectScope?.projectId) && agents.length > 0 && failedAgentBinding !== active?.id))
      return (
        <p role="status" className="px-5 py-2 text-sm text-center">
          {uiText('chat.history.loading')}
        </p>
      );
    if (!active && !isDraftOpen && isFetchingConversations)
      return (
        <p role="status" className="px-5 py-2 text-sm text-center">
          {uiText('chat.history.loading')}
        </p>
      );
    if (!active && conversationsError)
      return (
        <p role="alert" className="px-5 py-2 text-sm text-center">
          {conversationsError.message}
        </p>
      );
    // While a brand-new conversation is being created/navigated, show the user's
    // message and a preparing indicator immediately (zero-delay feedback). This
    // stays until the real ActiveChatPane has mounted and taken over.
    if (emptyMainOverride && isDraftOpen && !active) {
      return <div className="flex-1 flex flex-col min-h-0">{emptyMainOverride}</div>;
    }
    if (isDraftOpen || (optimisticSend && !active)) {
      return (
        <div className="flex-1 flex flex-col min-h-0">
          <EmptyState
            pendingSend={optimisticSend}
            hideAgentPicker={homeMode}
            onOpenAgentSettings={homeMode ? handleOpenLilkagentSettings : undefined}
            bypassExecutorPreflight={Boolean(onInterceptFirstSend)}
            onSend={async (text, attachments, target, command, draftAcpOptions) => {
              const resolvedAgentId = target?.kind === 'agent' ? target.id : (selectedAgentId ?? agents[0]?.id ?? null);
              const executeSend = async (overrideAgentId?: string) => {
                const effectiveAgentId = overrideAgentId || resolvedAgentId;
                const scopedDraftAcpOptions = !overrideAgentId || overrideAgentId === resolvedAgentId ? draftAcpOptions : null;
                // Show the user's message + a preparing indicator immediately, before
                // the create round-trip. Cleared once the real conversation pane mounts.
                if (text.trim() || attachments.length > 0) {
                  setOptimisticSend({
                    text: text.trim(),
                    attachments,
                    agentId: effectiveAgentId,
                  });
                }
                try {
                  await handleStartDraftSend(
                    text,
                    attachments,
                    effectiveAgentId ? { kind: 'agent', id: effectiveAgentId } : target,
                    command,
                    scopedDraftAcpOptions,
                  );
                  clearDraft('new');
                } catch (error) {
                  // Creation failed: drop the optimistic transcript so the user can retry.
                  setOptimisticSend(null);
                  throw error;
                }
              };
              if (onInterceptFirstSend) {
                const intercepted = await onInterceptFirstSend({
                  text,
                  attachments,
                  command,
                  agentId: resolvedAgentId ?? '',
                  resumeSend: executeSend,
                });
                if (intercepted) {
                  clearDraft('new');
                  return;
                }
              }
              await executeSend();
            }}
            agents={agents}
            selectedAgentId={selectedAgentId}
            onSelectedAgentChange={setSelectedAgentId}
            allowedAgentIds={projectScope || homeMode ? agents.map((agent) => agent.id) : undefined}
            draftValue={getDraft('new').text}
            onDraftValueChange={(text) => setDraft('new', text, getDraft('new').attachments)}
            draftAttachments={getDraft('new').attachments}
            onDraftAttachmentsChange={(attachments) => setDraft('new', getDraft('new').text, attachments)}
            projectScope={projectScope}
            agentSetupActions={homeMode ? undefined : agentSetupActions}
            emptyThreadHeader={emptyThreadHeader}
          />
        </div>
      );
    }

    if (active) {
      return (
        <ActiveChatPane
          key={active.id}
          conversation={active}
          surfaceActive={isWorkspaceSurfaceActive}
          onToastInfo={toast.info}
          onToastError={toast.error}
          onToastSuccess={toast.success}
          onManageAgent={handleManageAgent}
          selectedAgentId={selectedAgentId}
          onSelectedAgentChange={setSelectedAgentId}
          agents={agents}
          updateConversation={update}
          pendingInitialSend={pendingInitialSend}
          onInitialSendConsumed={(conversationId) => {
            handleInitialSendConsumed(conversationId);
            // The real pane now owns the optimistic bubble; drop the transient one.
            setOptimisticSend(null);
          }}
          draftValue={getDraft(active.id).text}
          onDraftValueChange={(text) => setDraft(active.id, text, getDraft(active.id).attachments)}
          draftAttachments={getDraft(active.id).attachments}
          onDraftAttachmentsChange={(attachments) => setDraft(active.id, getDraft(active.id).text, attachments)}
          onClearDraft={() => clearDraft(active.id)}
          projectScope={projectScope}
          onRegisterMenuHandler={handleRegisterActivePaneMenu}
          activityOpen={activityConversationId === active.id}
          activityFocusMessageId={activityConversationId === active.id ? activityFocusMessageId : null}
          onActivityOpenChange={(open, focusMsgId) => {
            setActivityConversationId(open ? active.id : null);
            setActivityFocusMessageId(open ? (focusMsgId ?? null) : null);
          }}
          agentSetupActions={homeMode ? undefined : agentSetupActions}
          hideAgentPicker={homeMode}
          onOpenAgentSettings={homeMode ? handleOpenLilkagentSettings : undefined}
        />
      );
    }

    return null;
  };

  const mainColumnClassName = projectScope ? mainClassName : `${mainClassName} flex flex-col min-h-0`;

  return (
    <WorkspaceShellOrFrame embedded={embeddedInWorkShell} surface="work">
      {!hideContextNav && <ChatContextNav activeCategory={chatCategory} onCategoryChange={setInternalChatCategory} counts={categoryCounts} />}
      <div data-work-surface="chat" className={styles.workSurface}>
        {conversationListPlacement === 'left' ? (
          <SidebarSlide hidden={leftSidebarHidden} side="left" fluidWidth>
            {renderSidebar()}
          </SidebarSlide>
        ) : null}
        {/* `external`: the list is portaled into the Work right panel's
            conversations section, so render it here without a SidebarSlide. */}
        {conversationListPlacement === 'external' ? renderSidebar() : null}
        <div className={mainColumnClassName} data-work-main>
          {!projectScope && !homeMode && <GlobalWorkspaceNotice surface="chat" />}
          <main
            className={`${mainClassName} flex-1 min-h-0`}
            aria-label={
              projectScope
                ? uiText('work.projectThread', {
                    name: projectScope.project.name,
                  })
                : uiText('chat.conversation.b70a33')
            }
          >
            <h1 className="lk-sr-only">
              {projectScope ? `${uiText('work.currentThread')} · ${projectScope.project.name}` : homeMode ? uiText('home.title') : 'Chat'}
            </h1>
            {renderMainPane()}
          </main>
        </div>
        {conversationListPlacement === 'right' ? (
          <SidebarSlide hidden={leftSidebarHidden} side="right" fluidWidth>
            {renderSidebar()}
          </SidebarSlide>
        ) : null}
      </div>
      {!embeddedInWorkShell ? <UniversalSelectionCommentLayer parentConversationId={activeConversationId} /> : null}
      <ShareDialog
        isOpen={Boolean(shareConversationId)}
        conversationId={shareConversationId ?? ''}
        onClose={() => setShareConversationId(null)}
        onToast={toast.success}
      />
      <RenameDialog
        isOpen={Boolean(renameTarget)}
        initialValue={renameTarget?.title ?? ''}
        isPending={update.isPending}
        errorMessage={renameError}
        onCancel={() => {
          setRenameTarget(null);
          setRenameError(null);
        }}
        onConfirm={handleRenameConfirm}
      />
      <ConfirmDialog
        isOpen={Boolean(deleteConversationTarget)}
        title={uiText('chat.delete.conversation.594d4d')}
        message={
          deleteConversationTarget
            ? uiText('chat.delete.conversation.its.history.will.be.permanently.deleted.957ffb', { value0: deleteConversationTarget.title })
            : ''
        }
        confirmLabel={uiText('chat.delete.8e7c13')}
        isPending={remove.isPending}
        onCancel={() => setDeleteConversationTarget(null)}
        onConfirm={handleDeleteConversation}
      />
      <ImportChatMarkdownDialog
        isOpen={importChatOpen}
        agents={agents}
        defaultAgentId={selectedAgentId ?? active?.targetId ?? null}
        isPending={importMarkdown.isPending}
        errorMessage={importChatError}
        onCancel={() => {
          setImportChatOpen(false);
          setImportChatError(null);
        }}
        onConfirm={handleImportMarkdownConfirm}
      />
      {newAgentOpen && <NewAgentDialog scopeProjectId={projectScope?.projectId} onClose={() => setNewAgentOpen(false)} onCreated={handleAgentCreated} />}
      {importAgentOpen && projectScope && (
        <WorkshopImportDialog
          resourceType="agents"
          projectId={projectScope.projectId}
          onImported={handleAgentImported}
          onClose={() => setImportAgentOpen(false)}
        />
      )}
    </WorkspaceShellOrFrame>
  );
}

/**
 * Zero-delay transcript shown the instant a new conversation's first message is
 * sent, before the create round-trip and the real pane mount complete. Renders the
 * user's message immediately plus a "preparing" indicator so there is never a gap
 * where the message appears to vanish.
 */
function OptimisticSendingPane({ text, attachmentCount }: { text: string; attachmentCount: number }) {
  // Mirror the real MessagesList layout EXACTLY (same wrapper class, scroller
  // padding/centering, list gap/maxWidth, and the same UserMsg bubble) so that
  // when this transient view is replaced by the live conversation pane there is
  // no visual jump, flicker, or background-color change — the user message stays
  // pixel-identical across the swap.
  const body = text || (attachmentCount > 0 ? uiText('chat.attachment.s.8f6131', { value0: attachmentCount }) : '');
  return (
    <Stack className={`lk-conversation-reading ${styles.optimisticRoot}`}>
      <section className={styles.optimisticScroller} aria-label={uiText('chat.conversation.messages.0c3607')}>
        <div className={styles.optimisticList} style={{ maxWidth: CHAT_CONTENT_MAX_WIDTH }}>
          <Stack gap={6}>
            <UserMsg text={body} />
          </Stack>
          <StreamingIndicator phase="connecting" />
        </div>
      </section>
    </Stack>
  );
}

interface ActiveChatPaneProps {
  conversation: ClientConversationListItem;
  surfaceActive?: boolean;
  onToastInfo: (message: string) => void;
  onToastError: (message: string) => void;
  onToastSuccess: (message: string) => void;
  onManageAgent: (agentId: string) => void;
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
  agents: ChatAgent[];
  /** Lifted to `ChatPage` so rename (from any sidebar row, or export snapshots) share one mutation instance. */
  updateConversation: ReturnType<typeof useConversations>['update'];
  pendingInitialSend: PendingInitialSend | null;
  onInitialSendConsumed: (conversationId: string) => void;
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onClearDraft: () => void;
  projectScope?: ProjectScope | null;
  onRegisterMenuHandler?: (handler: ((action: ChatAction) => void) | null, options: ActiveConversationMenuOptions) => void;
  activityOpen?: boolean;
  activityFocusMessageId?: string | null;
  onActivityOpenChange?: (open: boolean, focusMessageId?: string | null) => void;
  agentSetupActions?: {
    onCreateAgent?: () => void;
    onImportAgent?: () => void;
  };
  hideAgentPicker?: boolean;
  onOpenAgentSettings?: () => void;
}

/**
 * ActiveChatPane — agent conversations stream through `useConversationStream`.
 * Agency conversations render only the task execution panel (no chat composer).
 */
export function ActiveChatPane({
  conversation,
  onToastInfo,
  onToastError,
  onToastSuccess,
  onManageAgent,
  selectedAgentId,
  onSelectedAgentChange,
  agents,
  updateConversation,
  pendingInitialSend,
  onInitialSendConsumed,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  onClearDraft,
  projectScope = null,
  onRegisterMenuHandler,
  activityOpen = false,
  activityFocusMessageId = null,
  onActivityOpenChange,
  agentSetupActions,
  surfaceActive = true,
  hideAgentPicker = false,
  onOpenAgentSettings,
}: ActiveChatPaneProps) {
  // Stable taskId per conversation (client-synthesized until backend exposes one).
  const taskId = useMemo(() => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    // Fallback for environments without crypto.randomUUID
    return `task-${conversation.id}-${Date.now()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  const conversationTargetId = typeof conversation.targetId === 'string' ? conversation.targetId : undefined;
  // Fetch the full agent record for `kind === 'agent'` so the assistant bubble
  // shows the canonical name (e.g. "Assistente Geral") instead of a truncated
  // `targetName` snapshot persisted on the conversation row.
  const agentQuery = trpc.agentRouter.queryAgentById.useQuery(
    { id: conversationTargetId ?? '' },
    {
      enabled: conversation.kind === ConversationKind.AGENT && Boolean(conversationTargetId),
    },
  );
  const agent = agentQuery.data as ChatAgent | undefined;
  const resolvedAgentName = agent?.name ?? (typeof conversation.targetName === 'string' ? conversation.targetName : null);
  const activeAgentId = resolveChatAgentSelection(agents, selectedAgentId, conversationTargetId);
  const selectedAssistant =
    conversation.kind === ConversationKind.AGENT ? (agents.find((item) => item.id === activeAgentId) ?? (agent?.id === activeAgentId ? agent : null)) : null;
  const agentStatus = conversation.kind !== ConversationKind.AGENT || selectedAssistant ? 'ready' : agentQuery.isLoading ? 'loading' : 'unavailable';
  const composerAgents = selectedAssistant && !agents.some((item) => item.id === selectedAssistant.id) ? [selectedAssistant, ...agents] : agents;
  const acpProvider = selectedAssistant && isAcpAgent(selectedAssistant as ChatAgent) ? getPrimaryAcpProvider(selectedAssistant as ChatAgent) : null;
  const showAcpOptions = selectedAssistant ? shouldExposeAcpOptionsInChat(selectedAssistant as ChatAgent) : false;
  const warmAgentId = selectedAssistant?.id ?? null;
  const projectId = projectScope?.projectId ?? conversation.projectId ?? null;
  const workspaceCwd = projectScope?.project.localFolderPath ?? undefined;
  const acpWarm = useAcpWarmSession({
    projectId,
    conversationId: conversation.id,
    agentId: warmAgentId,
    workspaceCwd,
    enabled: Boolean(surfaceActive && selectedAssistant && shouldWarmAcpInChat(selectedAssistant as ChatAgent) && warmAgentId),
  });
  const {
    messages,
    historyNavigation,
    contextCheckpoints,
    streaming,
    isGenerating,
    send,
    canContinue,
    continueGeneration,
    resend,
    queue,
    steer,
    queuedMessages,
    updateQueuedMessage,
    removeQueuedMessage,
    cancel,
    error,
    isLoading,
    availableAcpCommands,
    respondToAcpUserPrompt,
  } = useConversationStream({
    conversationId: conversation.id,
    projectId: projectScope?.projectId,
    agentId: conversation.kind === ConversationKind.AGENT ? selectedAssistant?.id : conversationTargetId,
    warmSessionId: acpWarm.warmSessionId,
    taskId,
    context: workspaceCwd ? { currentPath: workspaceCwd } : undefined,
    surfaceActive,
  });
  useEffect(() => {
    if (!isGenerating) acpWarm.synchronize();
  }, [isGenerating, acpWarm.synchronize]);
  const persistedSubagents = useMemo(() => {
    const state = createStreamUiState();
    for (const message of messages) {
      for (const part of message.streamParts ?? []) reduceStreamEventState(state, part);
    }
    return toSubagentStateMap([...state.subagents.values()]);
  }, [messages]);
  const publishedSubagents = useMemo(
    () => new Map([...persistedSubagents, ...toSubagentStateMap(streaming?.subagents ?? [])]),
    [persistedSubagents, streaming?.subagents],
  );
  useEffect(() => {
    publishConversationSubagents(conversation.id, publishedSubagents);
    return () => publishConversationSubagents(null, new Map());
  }, [conversation.id, publishedSubagents]);
  const { reportConversationActivity, setActiveConversation } = useBackground();
  const wasStreamingRef = useRef(false);

  useEffect(() => {
    setActiveConversation(conversation.id);
    return () => setActiveConversation(null);
  }, [conversation.id, setActiveConversation]);

  useEffect(() => {
    if (error) {
      reportConversationActivity(conversation.id, 'error');
      wasStreamingRef.current = false;
      return;
    }
    if (!streaming) {
      if (wasStreamingRef.current) reportConversationActivity(conversation.id, 'completed');
      wasStreamingRef.current = false;
      return;
    }
    wasStreamingRef.current = true;
    reportConversationActivity(conversation.id, resolveBackgroundActivity(streaming));
  }, [conversation.id, error, reportConversationActivity, streaming]);
  const canManageAgent = conversation.kind === ConversationKind.AGENT && agent ? !isBuiltInChatAgent(agent) : false;
  const promptFileCandidates = useRootPromptFileCandidates('code', {
    includeGitIgnoredFilter: false,
    promptValue: draftValue,
    projectRoot: projectScope?.project?.localFolderPath || undefined,
    projectRootRequired: !!projectScope,
  });

  // Fetch agency steps (names only) when this is an agency conversation, to
  // drive `AgencyFlowInline`. Skipped for agent-kind conversations.
  const agencyQuery = trpc.lineRouter.queryLineById.useQuery(
    { id: conversationTargetId ?? '' },
    {
      enabled: conversation.kind === ConversationKind.AGENCY && Boolean(conversationTargetId),
    },
  );
  const agency = agencyQuery.data as ChatAgency | undefined;
  const resolvedTargetName =
    conversation.kind === ConversationKind.AGENCY
      ? (agency?.name ?? (typeof conversation.targetName === 'string' ? conversation.targetName : null))
      : resolvedAgentName;

  const isAgencyConversation = conversation.kind === ConversationKind.AGENCY;

  const conversationDetailQuery = trpc.conversationRouter.queryConversationById.useQuery({ id: conversation.id }, { enabled: isAgencyConversation });

  const resolvedLinkedTaskId =
    (conversationDetailQuery.data as { linkedTaskId?: string | null } | undefined)?.linkedTaskId ?? conversation.linkedTaskId ?? null;

  const agentSwitchPending = useRef(false);
  const handleComposerAgentChange = useCallback(
    async (agentId: string) => {
      if (agentSwitchPending.current || conversation.kind !== ConversationKind.AGENT || (activeAgentId === agentId && conversationTargetId === agentId)) return;

      const nextAgent = agents.find((item) => item.id === agentId);
      if (!nextAgent) {
        onToastError(uiText('chat.the.selected.agent.is.unavailable.c765fe'));
        return;
      }

      agentSwitchPending.current = true;
      try {
        await updateConversation.mutateAsync({
          id: conversation.id,
          targetId: nextAgent.id,
          targetName: nextAgent.name,
        });
        onSelectedAgentChange(agentId);
      } catch (error) {
        onToastError(error instanceof Error ? error.message : uiText('chat.could.not.change.the.agent.7ade35'));
      } finally {
        agentSwitchPending.current = false;
      }
    },
    [activeAgentId, agents, conversation.id, conversation.kind, conversationTargetId, onSelectedAgentChange, onToastError, updateConversation],
  );

  // Keep the first prompt through parent consumption and slow history hydration.
  const initialPromptRef = useRef(pendingInitialSend?.conversationId === conversation.id ? pendingInitialSend : null);
  const initialPrompt = initialPromptRef.current?.conversationId === conversation.id ? initialPromptRef.current : null;
  const initialSendFiredRef = useRef<string | null>(null);
  useEffect(() => {
    // The conversation already exists (its id is in pendingInitialSend), so we
    // do NOT wait for its query to finish loading. `send()` renders the bubble
    // synchronously and starts generation. A ref guard ensures the initial send
    // fires EXACTLY ONCE per conversation: the `streaming`/`pendingInitialSend`
    // state updates are async, so a re-render (or React double-invoke) could
    // otherwise call `send()` twice, and the second call is rejected by the
    // server with "already has an active generation" — surfacing as a spurious
    // interruption banner over a generation that actually succeeds.
    if (!pendingInitialSend || pendingInitialSend.conversationId !== conversation.id || streaming) return;
    if (initialSendFiredRef.current === conversation.id) return;
    initialSendFiredRef.current = conversation.id;
    onInitialSendConsumed(conversation.id);
    void send(pendingInitialSend.text, pendingInitialSend.attachments, pendingInitialSend.command);
  }, [conversation.id, onInitialSendConsumed, pendingInitialSend, send, streaming]);

  const handleMenuAction = useCallback(
    (action: ChatAction) => {
      if (action === 'inspect') {
        onActivityOpenChange?.(true);
        return;
      }
      if (action === 'manage-agent') {
        if (conversationTargetId) onManageAgent(conversationTargetId);
        return;
      }
      if (action === 'export-json' || action === 'export-md') {
        const url = resolveLocalApiUrl(`/conversations/${encodeURIComponent(conversation.id)}/export?format=${action === 'export-json' ? 'json' : 'markdown'}`);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = '';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        onToastSuccess(uiText('chat.export.started.54f35b'));
      }
    },
    [conversation.id, conversationTargetId, onActivityOpenChange, onManageAgent, onToastSuccess],
  );

  const handleMenuActionRef = useRef(handleMenuAction);
  handleMenuActionRef.current = handleMenuAction;

  const dispatchMenuAction = useCallback((action: ChatAction) => {
    handleMenuActionRef.current(action);
  }, []);

  useEffect(() => {
    onRegisterMenuHandler?.(isLoading ? null : dispatchMenuAction, {
      canManageAgent,
      canInspect: Boolean(projectId),
    });
    return () => onRegisterMenuHandler?.(null, {});
  }, [canManageAgent, dispatchMenuAction, onRegisterMenuHandler, projectId, isLoading]);

  if (isAgencyConversation && conversationTargetId) {
    return (
      <Stack className={`${paneChromeClassName} ${styles.paneChrome}`}>
        <AgencyConversationExecutionPanel
          agencyId={conversationTargetId}
          agencyName={resolvedTargetName}
          linkedTaskId={resolvedLinkedTaskId}
          conversationTitle={conversation.title}
          conversationCreatedAt={conversation.createdAt}
          projectId={projectScope?.projectId ?? null}
        />
        {activityOpen && projectId && (
          <div className={styles.activityOverlay}>
            <ConversationActivity
              projectId={projectId}
              conversationId={conversation.id}
              messages={messages}
              overlay
              onClose={() => onActivityOpenChange?.(false)}
            />
          </div>
        )}
      </Stack>
    );
  }

  return (
    <ActiveChatPaneWithChanges
      conversation={conversation}
      conversationTargetId={conversationTargetId}
      resolvedTargetName={resolvedTargetName}
      historyNavigation={historyNavigation}
      messages={
        messages.length === 0 && initialPrompt
          ? [
              {
                id: `pending-initial-${conversation.id}`,
                role: MessageRole.USER,
                content: [{ type: 'text', text: initialPrompt.text }],
                attachments: initialPrompt.attachments,
                createdAt: new Date(),
              },
            ]
          : messages
      }
      contextCheckpoints={contextCheckpoints}
      streaming={streaming}
      error={error}
      canContinue={canContinue}
      continueGeneration={continueGeneration}
      resend={resend}
      isLoading={isLoading}
      send={send}
      queue={queue}
      steer={steer}
      queuedMessages={queuedMessages}
      updateQueuedMessage={updateQueuedMessage}
      removeQueuedMessage={removeQueuedMessage}
      cancel={async () => {
        reportConversationActivity(conversation.id, 'cancelled');
        return cancel();
      }}
      isGenerating={isGenerating}
      draftValue={draftValue}
      onDraftValueChange={onDraftValueChange}
      draftAttachments={draftAttachments}
      onDraftAttachmentsChange={onDraftAttachmentsChange}
      onClearDraft={onClearDraft}
      onToastInfo={onToastInfo}
      onToastError={onToastError}
      selectedAssistant={selectedAssistant}
      updateConversation={updateConversation}
      promptFileCandidates={promptFileCandidates}
      agents={composerAgents}
      selectedAgentId={activeAgentId}
      agentStatus={agentStatus}
      handleComposerAgentChange={handleComposerAgentChange}
      acpProvider={acpProvider && acpWarm.providerName ? { ...acpProvider, name: acpWarm.providerName } : acpProvider}
      showAcpOptions={showAcpOptions}
      warmAgentId={warmAgentId}
      acpWarm={acpWarm}
      availableAcpCommands={availableAcpCommands}
      respondToAcpUserPrompt={respondToAcpUserPrompt}
      projectScope={projectScope}
      activityOpen={activityOpen}
      activityFocusMessageId={activityFocusMessageId}
      onActivityOpen={(focusMsgId) => onActivityOpenChange?.(true, focusMsgId ?? null)}
      onActivityClose={() => onActivityOpenChange?.(false, null)}
      agentSetupActions={agentSetupActions}
      hideAgentPicker={hideAgentPicker}
      onOpenAgentSettings={onOpenAgentSettings}
    />
  );
}

/**
 * Conversation pane. File changes are intentionally rendered only by Cowork's
 * project-level Changes category.
 */
function ActiveChatPaneWithChanges({
  conversation,
  conversationTargetId,
  resolvedTargetName,
  messages,
  historyNavigation,
  contextCheckpoints,
  streaming,
  error,
  canContinue,
  continueGeneration,
  resend,
  isLoading,
  send,
  queue,
  steer,
  queuedMessages,
  updateQueuedMessage,
  removeQueuedMessage,
  cancel,
  isGenerating,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  onClearDraft,
  onToastInfo,
  onToastError,
  selectedAssistant,
  updateConversation,
  promptFileCandidates,
  agents,
  selectedAgentId,
  agentStatus,
  handleComposerAgentChange,
  acpProvider,
  showAcpOptions,
  warmAgentId,
  acpWarm,
  availableAcpCommands,
  respondToAcpUserPrompt,
  projectScope,
  activityOpen,
  activityFocusMessageId,
  onActivityOpen,
  onActivityClose,
  agentSetupActions,
  hideAgentPicker = false,
  onOpenAgentSettings,
}: {
  conversation: ClientConversationListItem;
  conversationTargetId: string | undefined;
  resolvedTargetName: string | null;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — messages shape varies by source
  messages: any[];
  historyNavigation: import('@/client/lilka/hooks/useConversationHistoryWindow').ConversationHistoryNavigation;
  contextCheckpoints: import('@/server/shared/types/message-generation.type').ConversationContextCheckpoint[];
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — streaming state from useConversationStream
  streaming: any;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — error shape from hook
  error: any;
  canContinue: boolean;
  continueGeneration: () => Promise<void>;
  resend: (() => Promise<void>) | null;
  isLoading: boolean;
  send: (
    text: string,
    attachments?: ConversationStreamAttachmentInput[],
    command?: CommandInvocation,
    options?: { editFromMessageId?: string },
  ) => Promise<void>;
  queue: (text: string, attachments?: ConversationStreamAttachmentInput[], command?: CommandInvocation) => Promise<void>;
  steer: (queuedMessageId: string) => Promise<void>;
  queuedMessages: import('@/client/lilka/hooks/useConversationStream').QueuedConversationMessage[];
  updateQueuedMessage: (queuedMessageId: string, userPrompt: string) => void;
  removeQueuedMessage: (queuedMessageId: string) => void;
  cancel: () => Promise<boolean>;
  isGenerating: boolean;
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onClearDraft: () => void;
  onToastInfo: (message: string) => void;
  onToastError: (message: string) => void;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — agent shape
  selectedAssistant: any;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — mutation instance
  updateConversation: any;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — prompt file candidates
  promptFileCandidates: any;
  agents: ChatAgent[];
  selectedAgentId: string | null;
  agentStatus: 'ready' | 'loading' | 'unavailable';
  handleComposerAgentChange: (agentId: string) => Promise<void>;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — ACP provider shape
  acpProvider: any;
  showAcpOptions: boolean;
  warmAgentId: string | null;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — ACP warm session shape
  acpWarm: any;
  availableAcpCommands: Array<{
    name: string;
    description: string;
    inputHint?: string | null;
  }>;
  respondToAcpUserPrompt: (input: {
    outcome: import('@/client/lilka/components/molecules/AcpUserPromptCard/index').AcpUserPromptOutcome;
    answers?: import('@/client/lilka/components/molecules/AcpUserPromptCard/index').AcpUserPromptAnswer[];
  }) => Promise<void>;
  projectScope?: ProjectScope | null;
  activityOpen: boolean;
  activityFocusMessageId?: string | null;
  onActivityOpen: (focusMessageId?: string) => void;
  onActivityClose: () => void;
  agentSetupActions?: {
    onCreateAgent?: () => void;
    onImportAgent?: () => void;
  };
  hideAgentPicker?: boolean;
  onOpenAgentSettings?: () => void;
}) {
  const projectId = projectScope?.projectId ?? null;
  const openWorkPanel = useOpenWorkPanel(projectId);
  const workspaceProjectId = projectId ?? conversation.projectId ?? null;
  const requiresLocalWorkspace = Boolean(workspaceProjectId && !conversation.workspaceSelection);
  const [localWorkspaceReadyFor, setLocalWorkspaceReadyFor] = useState<string | null>(null);
  const setLocalWorkspaceReady = useCallback((ready: boolean) => setLocalWorkspaceReadyFor(ready ? conversation.id : null), [conversation.id]);
  const workspaceBlocked = requiresLocalWorkspace && localWorkspaceReadyFor !== conversation.id;
  const showEmptyWorkspaceGuide = Boolean(projectScope && !isLoading && !streaming && messages.length === 0);
  const focusComposerWithAtMention = useCallback(() => {
    const trimmedEnd = draftValue.trimEnd();
    onDraftValueChange(trimmedEnd ? `${trimmedEnd} @` : '@');
    requestAnimationFrame(() => {
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea[data-composer-input="true"]');
      if (textarea) {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      }
    });
  }, [draftValue, onDraftValueChange]);
  const chatContent = (
    <div className={styles.chatColumn}>
      <Stack className={styles.chatStack}>
        {isLoading && (
          <p role="status" className="px-5 py-2 text-sm text-center">
            {uiText('chat.history.loading')}
          </p>
        )}
        <GoalBar conversationId={conversation.id} isGenerating={isGenerating} />
        {showEmptyWorkspaceGuide && projectScope ? (
          <div className={`${emptyStateClassName} ${styles.emptyScroller}`}>
            <EmptyWorkspaceThreadGuide
              agentName={resolvedTargetName ?? selectedAssistant?.name ?? null}
              threadTitle={conversation.title}
              projectName={projectScope.project.name}
              showLinesShortcut={projectScope.project.workspaceKind !== 'home'}
              showDiffShortcut={projectHasGitWorkspace(projectScope.project)}
              onReferenceFile={focusComposerWithAtMention}
              onOpenLines={() => openWorkPanel('tasks')}
              onOpenDiff={() => openWorkPanel('changes')}
            />
          </div>
        ) : (
          <MessagesList
            historyNavigation={historyNavigation}
            conversation={
              {
                id: conversation.id,
                projectId: conversation.projectId,
                title: conversation.title,
                kind: conversation.kind,
                surface: conversation.surface,
                targetId: conversationTargetId,
                targetName: resolvedTargetName,
                pinned: conversation.pinned,
                createdAt: conversation.createdAt,
                updatedAt: conversation.updatedAt,
                messages,
                contextCheckpoints,
              } as unknown as ConversationResponse
            }
            streaming={streaming}
            onRespondToAcpUserPrompt={respondToAcpUserPrompt}
            onInspectActivity={projectId ? onActivityOpen : undefined}
            onEditUserMessage={(messageId, nextText) =>
              void send(nextText, undefined, undefined, {
                editFromMessageId: messageId,
              })
            }
          />
        )}
        <ClosedRunInput key={`closed-input:${conversation.id}`} conversationId={conversation.id} />

        {error && (
          <div className="px-5 py-1.5 text-[11.5px] text-err text-center" role="alert">
            <span>{error.message}</span>
            {canContinue ? (
              <button type="button" className="ml-2 underline font-semibold" onClick={() => void continueGeneration()}>
                {uiText('chat.continue.action')}
              </button>
            ) : resend ? (
              <button type="button" className="ml-2 underline font-semibold" onClick={() => void resend()}>
                {uiText('components.resend.7ab7bf')}
              </button>
            ) : null}
          </div>
        )}

        {agentStatus !== 'ready' && (
          <p role={agentStatus === 'loading' ? 'status' : 'alert'} className="px-5 py-1.5 text-[11.5px] text-center">
            {agentStatus === 'loading'
              ? uiText('chat.loading.the.conversation.s.agent.d95b2e')
              : uiText('chat.the.conversation.s.agent.is.unavailable.select.an.available.60177e')}
          </p>
        )}
        {requiresLocalWorkspace && workspaceProjectId && (
          <ConversationWorkspacePicker
            key={conversation.id}
            conversationId={conversation.id}
            projectId={workspaceProjectId}
            onReadyChange={setLocalWorkspaceReady}
          />
        )}
        <ChatComposer
          composerId={conversation.id}
          value={draftValue}
          onValueChange={onDraftValueChange}
          attachments={draftAttachments}
          onAttachmentsChange={onDraftAttachmentsChange}
          goalEnabled={
            conversation.kind === ConversationKind.AGENT &&
            Boolean(conversationTargetId) &&
            Boolean(conversation.projectId) &&
            agentStatus === 'ready' &&
            !workspaceBlocked
          }
          onSend={async (text, attachments, command) => {
            if (workspaceBlocked || agentStatus !== 'ready' || updateConversation.isPending) return;
            const untitled = messages.length === 0 && conversation.title === uiText('chat.new.conversation.09adc6');
            if ((!conversationTargetId && selectedAssistant) || untitled) {
              await updateConversation.mutateAsync({
                id: conversation.id,
                ...(!conversationTargetId && selectedAssistant
                  ? {
                      targetId: selectedAssistant.id,
                      targetName: selectedAssistant.name,
                    }
                  : {}),
                ...(untitled
                  ? {
                      title: titleFromPrompt(titleSourceFromPrompt(text), attachments),
                    }
                  : {}),
              });
            }
            // Text-only fast path: skip the upload round-trip entirely so `send`
            // — and its synchronous optimistic user bubble — runs on the same
            // tick the composer cleared, with no microtask hop in between.
            if (attachments.length === 0) {
              await send(text, undefined, command);
              onClearDraft();
              return;
            }
            const uploaded = await uploadAttachments(attachments, onToastError);
            if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) {
              return;
            }
            if (uploaded.length < attachments.length) {
              onToastInfo(
                uiText('chat.attachment.s.failed.to.upload.a10a5e', {
                  value0: attachments.length - uploaded.length,
                }),
              );
            }
            await send(text, uploaded.length > 0 ? uploaded : undefined, command);
            onClearDraft();
          }}
          onQueue={async (text, attachments, command) => {
            if (workspaceBlocked || agentStatus !== 'ready' || updateConversation.isPending) return;
            const untitled = messages.length === 0 && conversation.title === uiText('chat.new.conversation.09adc6');
            if ((!conversationTargetId && selectedAssistant) || untitled) {
              await updateConversation.mutateAsync({
                id: conversation.id,
                ...(!conversationTargetId && selectedAssistant
                  ? {
                      targetId: selectedAssistant.id,
                      targetName: selectedAssistant.name,
                    }
                  : {}),
                ...(untitled
                  ? {
                      title: titleFromPrompt(titleSourceFromPrompt(text), attachments),
                    }
                  : {}),
              });
            }
            const uploaded = await uploadAttachments(attachments, onToastError);
            if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) return;
            await queue(text, uploaded.length > 0 ? uploaded : undefined, command);
            onClearDraft();
          }}
          queuedMessages={queuedMessages}
          onUpdateQueuedMessage={updateQueuedMessage}
          onRemoveQueuedMessage={removeQueuedMessage}
          onSteerQueuedMessage={steer}
          onStop={cancel}
          canContinue={canContinue}
          onContinue={async () => {
            if (workspaceBlocked || agentStatus !== 'ready' || updateConversation.isPending) return;
            await continueGeneration();
          }}
          generating={isGenerating}
          disabled={workspaceBlocked || isLoading || agentStatus !== 'ready' || updateConversation.isPending}
          projectId={projectScope?.projectId ?? null}
          fileCandidates={promptFileCandidates}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onAgentChange={hideAgentPicker ? undefined : (agentId) => void handleComposerAgentChange(agentId)}
          agentSelectionDisabled={isLoading || updateConversation.isPending}
          onCreateAgent={hideAgentPicker ? undefined : agentSetupActions?.onCreateAgent}
          onImportAgent={hideAgentPicker ? undefined : agentSetupActions?.onImportAgent}
          onOpenAgentSettings={onOpenAgentSettings}
          acpProvider={acpProvider && acpWarm.providerName ? { ...acpProvider, name: acpWarm.providerName } : acpProvider}
          showAcpOptions={showAcpOptions}
          acpAgentId={warmAgentId}
          acpDiscovery={
            acpWarm.discovery
              ? {
                  ...acpWarm.discovery,
                  availableCommands: availableAcpCommands.length ? availableAcpCommands : acpWarm.discovery.availableCommands,
                }
              : null
          }
          acpWarmStatus={isGenerating ? 'busy' : acpWarm.status}
          acpWarmSessionId={acpWarm.warmSessionId}
          acpConversationId={conversation.id}
          onAcpRefresh={acpWarm.refresh}
          onAcpDiscoveryUpdate={acpWarm.patchDiscovery}
          contextWindow={{
            conversationId: conversation.id,
            usage: resolveChatContextUsage({
              messages,
              streaming,
              checkpoints: contextCheckpoints,
            }),
            fallbackContextWindow: resolveChatContextWindow(selectedAssistant, agents),
          }}
        />

        {activityOpen && projectId && (
          <div className={styles.activityOverlay}>
            <ConversationActivity
              projectId={projectId}
              conversationId={conversation.id}
              messages={messages}
              focusMessageId={activityFocusMessageId}
              live={streaming !== null}
              overlay
              onClose={onActivityClose}
            />
          </div>
        )}
      </Stack>
    </div>
  );

  return <Stack className={`${paneChromeClassName} ${styles.paneChrome}`}>{chatContent}</Stack>;
}

interface EmptyStateProps {
  pendingSend?: { text: string; attachments: ChatComposerAttachment[] } | null;
  onSend: (
    text: string,
    attachments: ChatComposerAttachment[],
    target?: AgentAgencyPickerValue | null,
    command?: CommandInvocation,
    draftAcpOptions?: Record<string, unknown> | null,
  ) => void | Promise<void>;
  agents: ChatAgent[];
  selectedAgentId: string | null;
  onSelectedAgentChange: (agentId: string) => void;
  allowedAgentIds?: string[];
  draftValue: string;
  onDraftValueChange: (value: string) => void;
  draftAttachments: ChatComposerAttachment[];
  onDraftAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  projectScope?: ProjectScope | null;
  workspaceControl?: ReactNode;
  agentSetupActions?: {
    onCreateAgent?: () => void;
    onImportAgent?: () => void;
  };
  centerComposer?: boolean;
  hideAgentPicker?: boolean;
  onOpenAgentSettings?: () => void;
  bypassExecutorPreflight?: boolean;
  emptyThreadHeader?: ReactNode;
}

/** EmptyState — nova conversa com agente. Tasks de agência ficam na aba Agências. */
export function EmptyState({
  pendingSend,
  onSend,
  agents,
  selectedAgentId,
  onSelectedAgentChange,
  allowedAgentIds,
  draftValue,
  onDraftValueChange,
  draftAttachments,
  onDraftAttachmentsChange,
  projectScope = null,
  workspaceControl,
  agentSetupActions,
  centerComposer = false,
  hideAgentPicker = false,
  onOpenAgentSettings,
  bypassExecutorPreflight = false,
  emptyThreadHeader,
}: EmptyStateProps) {
  const allowedAgents = useMemo(() => (allowedAgentIds ? agents.filter((agent) => allowedAgentIds.includes(agent.id)) : agents), [agents, allowedAgentIds]);
  const selectedAgent = selectedAgentId;
  const target: AgentAgencyPickerValue | null = selectedAgent ? { kind: 'agent', id: selectedAgent } : null;
  const resolvedAgent = useMemo(() => (selectedAgent ? (agents.find((a) => a.id === selectedAgent) ?? null) : null), [agents, selectedAgent]);
  const acpProvider = resolvedAgent && isAcpAgent(resolvedAgent) ? getPrimaryAcpProvider(resolvedAgent) : null;
  const showAcpOptions = resolvedAgent ? shouldExposeAcpOptionsInChat(resolvedAgent) : false;

  // Temporary conversationId for the warm session — released automatically when EmptyState unmounts.
  const draftConversationId = useMemo(() => crypto.randomUUID(), []);
  const [draftAcpState, setDraftAcpState] = useState<{
    agentId: string | null;
    options: Record<string, unknown>;
  } | null>(null);
  const draftAcpOptions = draftAcpState?.agentId === selectedAgent ? draftAcpState.options : null;
  const acpWarm = useAcpWarmSession({
    projectId: projectScope?.projectId ?? null,
    conversationId: draftConversationId,
    agentId: selectedAgent,
    workspaceCwd: projectScope?.project?.localFolderPath ?? undefined,
    enabled: Boolean(resolvedAgent && shouldWarmAcpInChat(resolvedAgent) && selectedAgent),
  });

  const composerNode = (
    <ChatComposer
      composerId="new"
      disabled={Boolean(pendingSend)}
      generating={Boolean(pendingSend)}
      bypassExecutorPreflight={bypassExecutorPreflight}
      value={draftValue}
      onValueChange={onDraftValueChange}
      attachments={draftAttachments}
      onAttachmentsChange={onDraftAttachmentsChange}
      onSend={async (text, attachments, command) => {
        if (!target && !hideAgentPicker) return;
        await onSend(text, attachments, target, command, draftAcpOptions);
      }}
      agents={allowedAgents}
      selectedAgentId={selectedAgent}
      onAgentChange={hideAgentPicker ? undefined : onSelectedAgentChange}
      onCreateAgent={hideAgentPicker ? undefined : agentSetupActions?.onCreateAgent}
      onImportAgent={hideAgentPicker ? undefined : agentSetupActions?.onImportAgent}
      onOpenAgentSettings={onOpenAgentSettings}
      acpProvider={acpProvider && acpWarm.providerName ? { ...acpProvider, name: acpWarm.providerName } : acpProvider}
      showAcpOptions={showAcpOptions}
      acpAgentId={selectedAgent}
      acpDiscovery={acpWarm.discovery}
      acpWarmStatus={acpWarm.status}
      acpWarmSessionId={acpWarm.warmSessionId}
      acpConversationId={null}
      onAcpOptionsPersist={(options) => setDraftAcpState({ agentId: selectedAgent, options })}
      onAcpRefresh={acpWarm.refresh}
      onAcpDiscoveryUpdate={acpWarm.patchDiscovery}
      projectId={projectScope?.projectId ?? null}
      workspaceControl={workspaceControl}
      contextWindow={{
        conversationId: null,
        usage: resolveChatContextUsage({
          messages: [],
          streaming: null,
          checkpoints: [],
        }),
        fallbackContextWindow: resolveChatContextWindow(resolvedAgent, agents),
      }}
    />
  );

  const openWorkPanel = useOpenWorkPanel(projectScope?.projectId ?? null);
  const focusComposerWithAtMention = useCallback(() => {
    const trimmedEnd = draftValue.trimEnd();
    onDraftValueChange(trimmedEnd ? `${trimmedEnd} @` : '@');
    requestAnimationFrame(() => {
      const textarea = document.querySelector<HTMLTextAreaElement>('textarea[data-composer-input="true"]');
      if (textarea) {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      }
    });
  }, [draftValue, onDraftValueChange]);

  if (centerComposer && !pendingSend) {
    return (
      <Stack className={`${paneChromeClassName} ${styles.paneChrome}`}>
        <div className={styles.centeredEmptyState}>{composerNode}</div>
      </Stack>
    );
  }

  return (
    <Stack className={`${paneChromeClassName} ${styles.paneChrome}`}>
      {pendingSend ? (
        <OptimisticSendingPane text={pendingSend.text} attachmentCount={pendingSend.attachments.length} />
      ) : emptyThreadHeader ? (
        <div className={`${emptyStateClassName} ${styles.emptyScroller}`}>{emptyThreadHeader}</div>
      ) : projectScope && !hideAgentPicker ? (
        <div className={`${emptyStateClassName} ${styles.emptyScroller}`}>
          <EmptyWorkspaceThreadGuide
            agentName={resolvedAgent?.name ?? null}
            projectName={projectScope.project.name}
            showLinesShortcut={projectScope.project.workspaceKind !== 'home'}
            showDiffShortcut={projectHasGitWorkspace(projectScope.project)}
            onReferenceFile={focusComposerWithAtMention}
            onOpenLines={() => openWorkPanel('tasks')}
            onOpenDiff={() => openWorkPanel('changes')}
          />
        </div>
      ) : (
        <div className={`${emptyStateClassName} ${styles.emptyScroller}`} aria-hidden="true" />
      )}

      {composerNode}
    </Stack>
  );
}

function EmptyWorkspaceThreadGuide({
  agentName,
  threadTitle,
  projectName,
  showLinesShortcut,
  showDiffShortcut,
  onReferenceFile,
  onOpenLines,
  onOpenDiff,
}: {
  agentName: string | null;
  threadTitle?: string | null;
  projectName: string;
  showLinesShortcut: boolean;
  showDiffShortcut: boolean;
  onReferenceFile: () => void;
  onOpenLines: () => void;
  onOpenDiff: () => void;
}) {
  const defaultTitle = uiText('chat.new.conversation.09adc6');
  const trimmedTitle = threadTitle?.trim();
  const subtitle = trimmedTitle && trimmedTitle !== defaultTitle ? trimmedTitle : uiText('work.chat.empty.newThreadIn', { project: projectName });

  return (
    <div className={styles.emptyThreadGuide} data-empty-thread-guide="true">
      <div className={styles.emptyThreadIdentity}>
        {agentName ? (
          <div className={styles.emptyThreadAgentRow}>
            <Icon name="Agents" size="sm" aria-hidden="true" />
            <span className={styles.emptyThreadAgentName}>{agentName}</span>
          </div>
        ) : null}
        <p className={styles.emptyThreadSubtitle}>{subtitle}</p>
      </div>
      <div className={styles.emptyThreadShortcuts}>
        <button type="button" className={styles.emptyThreadShortcut} onClick={onReferenceFile}>
          <Icon name="File" size="sm" aria-hidden="true" />
          <span>{uiText('work.chat.empty.shortcutFile')}</span>
        </button>
        {showLinesShortcut ? (
          <button type="button" className={styles.emptyThreadShortcut} onClick={onOpenLines}>
            <Icon name="Agency" size="sm" aria-hidden="true" />
            <span>{uiText('work.chat.empty.shortcutLine')}</span>
          </button>
        ) : null}
        {showDiffShortcut ? (
          <button type="button" className={styles.emptyThreadShortcut} onClick={onOpenDiff}>
            <Icon name="Git" size="sm" aria-hidden="true" />
            <span>{uiText('work.chat.empty.shortcutDiff')}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
