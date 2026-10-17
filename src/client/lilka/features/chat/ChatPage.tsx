import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { AgentAgencyPickerValue } from '@/client/lilka/components/molecules/AgentAgencyPicker';
import { isBuiltInChatAgent, resolveChatAgentSelection } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { GlobalWorkspaceNotice } from '@/client/lilka/components/molecules/GlobalWorkspaceNotice';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { SidebarSlide } from '@/client/lilka/components/molecules/SidebarSlide';
import { StreamingIndicator } from '@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg/UserMsg';
import { WorkspaceShellOrFrame } from '@/client/lilka/components/shells/WorkspaceShell';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useBackground } from '@/client/lilka/features/appearance/backgrounds/BackgroundContext';
import { resolveBackgroundActivity } from '@/client/lilka/features/appearance/backgrounds/resolveBackgroundActivity';
import { publishConversationSubagents } from '@/client/lilka/features/chat/subagentTargets';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import { ConversationActivity } from '@/client/lilka/features/conversation-debugger';
import { useActiveProjectWork } from '@/client/lilka/features/projects/contexts/ActiveProjectWorkContext';
import { projectAgenciesPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { projectSyncOrchestrator } from '@/client/lilka/features/projects/sync/ProjectSyncOrchestrator';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { ResizableWorkSidePanel } from '@/client/lilka/features/projects/views/ResizableWorkSidePanel';
import { ThreadAccessPanel } from '@/client/lilka/features/projects/views/ThreadAccessPanel';
import { useWorkConversationIndexHost } from '@/client/lilka/features/projects/views/workConversationIndexHostContext';
import { WorkshopImportDialog } from '@/client/lilka/features/workshop/WorkshopImportDialog';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useAcpWarmSession } from '@/client/lilka/hooks/useAcpWarmSession';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_CHAT_EVENT } from '@/client/lilka/lib/events';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { SubagentState } from '@/client/lilka/types';
import { getPrimaryAcpProvider, isAcpAgent, shouldExposeAcpOptionsInChat, shouldWarmAcpInChat } from '@/client/lilka/utils/agentPresentation';
import { createStreamUiState, reduceStreamEventState } from '@/client/lilka/utils/stream-event-state';
import type { ConversationListItemResponse, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { ConversationStreamAttachmentInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { sanitizeGitBranchName, suggestBranchNameFromTitle } from '@/server/shared/helpers/git-branch.helper';
import { collectPresentationSecrets, redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';
import { useWorkspaceSurfaceActive } from '../projects/contexts/WorkspaceSurfaceActivityContext';
import { CHAT_CONTENT_MAX_WIDTH } from './chatLayout';
import { AgencyConversationExecutionPanel } from './components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel';
import type { ChatAction } from './components/ChatActionsMenu';
import { ChatComposer, type ChatComposerAttachment, type CommandInvocation } from './components/ChatComposer';
import { type ChatCategory, ChatContextNav } from './components/ChatContextNav/ChatContextNav';
import { type ActiveConversationMenuOptions, ChatConversationList, ChatSidebar } from './components/ChatSidebar';
import { ClosedRunInput } from './components/ClosedRunInput';
import { ConversationWorkspacePicker } from './components/ConversationWorkspacePicker/ConversationWorkspacePicker';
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
function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportConversationAsJson(conversation: ConversationResponse) {
  const payload = {
    id: conversation.id,
    title: conversation.title,
    kind: conversation.kind,
    surface: conversation.surface,
    targetId: conversation.targetId,
    targetName: conversation.targetName ?? null,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    messages: conversation.messages,
  };
  const filename = `${redactPresentationText(conversation.title, collectPresentationSecrets(conversation)).replace(/[^\w-]+/g, '_') || uiText('chat.conversation.64ad60')}.json`;
  downloadBlob(filename, JSON.stringify(redactPresentationValue(payload), null, 2), 'application/json');
}

function exportConversationAsMarkdown(conversation: ConversationResponse) {
  const secrets = collectPresentationSecrets(conversation);
  const lines: string[] = [];
  lines.push(`# ${redactPresentationText(conversation.title, secrets)}`);
  lines.push('');
  lines.push(uiText('chat.type.a94ec2', { value0: conversation.kind }));
  if (conversation.targetName)
    lines.push(
      uiText('chat.agent.agency.8c429b', {
        value0: redactPresentationText(conversation.targetName, secrets),
      }),
    );
  lines.push(
    uiText('chat.created.at.4a9b62', {
      value0: new Date(conversation.createdAt).toISOString(),
    }),
  );
  lines.push('');
  for (const msg of conversation.messages) {
    const label = msg.role === 'user' ? uiText('chat.user.f32c13') : msg.role === 'assistant' ? uiText('components.assistant.4bd9b3') : msg.role;
    lines.push(`## ${label}`);
    lines.push('');
    lines.push(redactPresentationText(messageContentToText(msg.content), secrets));
    lines.push('');
    const toolParts = msg.streamParts?.filter((part) => part.type === 'tool-call' || part.type === 'tool-result' || part.type === 'tool-error') ?? [];
    if (toolParts.length) {
      const content = JSON.stringify(redactPresentationValue(toolParts, secrets), null, 2);
      const fence = '`'.repeat([...content.matchAll(/`+/g)].reduce((length, match) => Math.max(length, match[0].length + 1), 3));
      lines.push(uiText('chat.tools.recorded.events.with.credentials.protected.de38ca'), '', `${fence}json`, content, fence, '');
    }
  }
  const filename = `${redactPresentationText(conversation.title, secrets).replace(/[^\w-]+/g, '_') || uiText('chat.conversation.64ad60')}.md`;
  downloadBlob(filename, lines.join('\n'), 'text/markdown');
}

export interface ChatPageProps {
  projectScope?: ProjectScope | null;
  hideContextNav?: boolean;
  /** Parent {@link ProjectWorkPage} already wraps the work layout in {@link WorkspaceShell}. */
  embeddedInWorkShell?: boolean;
  category?: ChatCategory;
  sidebarHeader?: ReactNode;
  openInLocalDraft?: boolean;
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
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [importAgentOpen, setImportAgentOpen] = useState(false);
  const pendingRowExportRef = useRef<{ conversationId: string; action: ChatAction } | null>(null);
  const [activeConversationMenu, setActiveConversationMenu] = useState<ActiveConversationMenuOptions>({});
  const [activityConversationId, setActivityConversationId] = useState<string | null>(null);
  const activePaneMenuRef = useRef<((action: ChatAction) => void) | null>(null);
  const [internalChatCategory, setInternalChatCategory] = useState<ChatCategory>('all');
  const chatCategory = category ?? internalChatCategory;
  const { chatSidebarHidden, workLeftSidebarHidden } = useWorkspaceChrome();
  const conversationIndexHost = useWorkConversationIndexHost();
  const externalIndexHostEl = conversationListPlacement === 'external' ? (conversationIndexHost?.hostEl ?? null) : null;
  // Inside the project work layout (hideContextNav), the unified left-sidebar
  // toggle owns visibility; standalone chat keeps its own chatSidebarHidden.
  // `external` placement lives inside the right panel's conversations section —
  // its visibility is governed by that section's toggle, never by a left toggle.
  const leftSidebarHidden = conversationListPlacement === 'external' ? false : hideContextNav ? workLeftSidebarHidden : chatSidebarHidden;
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
  const [optimisticSend, setOptimisticSend] = useState<{ text: string; attachments: ChatComposerAttachment[]; agentId: string | null } | null>(null);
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
  const handleManageAgent = useCallback(
    (agentId: string) => {
      navigate(
        projectScope ? `/projects/${projectScope.projectId}/harness/workshop/agents/${encodeURIComponent(agentId)}/identity` : '/console/intelligence/catalog',
      );
    },
    [navigate, projectScope],
  );
  const handleSelectConversation = useCallback(
    (id: string | null) => {
      if (pendingRowExportRef.current?.conversationId !== id) pendingRowExportRef.current = null;
      setIsDraftOpen(false);
      if (id && id === activeConversationId && activityConversationId === id) {
        setActivityConversationId(null);
        return;
      }
      if (id !== activeConversationId) setActivityConversationId(null);
      setActiveConversationId(id, { replace: false });
    },
    [activeConversationId, activityConversationId, setActiveConversationId, setIsDraftOpen],
  );
  const handleStartDraft = useCallback(() => {
    startShellDraft();
    setActiveConversationId(null, { replace: false });
  }, [setActiveConversationId, startShellDraft]);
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
        },
      ]);
      if (!activeConversationId) setIsDraftOpen(true);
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
    update,
    remove,
    isLoading: isLoadingGlobalConversations,
    isFetching: isFetchingGlobal,
    error: globalConversationsError,
  } = useConversations({ surface: 'chat', enabled: !projectScope && isWorkspaceSurfaceActive });
  const {
    conversations: projectScopedConversations,
    isLoading: isLoadingProjectConversations,
    isFetching: isFetchingProject,
    error: projectConversationsError,
  } = useProjectConversations(projectScope?.projectId);
  const isLoadingSidebarConversations = projectScope ? isLoadingProjectConversations : isLoadingGlobalConversations;
  const isFetchingConversations = projectScope ? isFetchingProject : isFetchingGlobal;
  const conversationsError = projectScope ? projectConversationsError : globalConversationsError;
  const { toast, showInfo, showError, showSuccess, hideToast } = useToast();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    enabled: !projectScope && isWorkspaceSurfaceActive,
    staleTime: CHAT_REFERENCE_DATA_STALE_TIME_MS,
  });
  const agents = useMemo(() => {
    const globalAgents = (agentsQuery.data ?? []) as ChatAgent[];
    if (!projectScope) return globalAgents;
    return projectScope.linkedAgents as ChatAgent[];
  }, [agentsQuery.data, projectScope]);
  useEffect(() => {
    if (!projectScope && agentsQuery.isLoading) return;
    setSelectedAgentId((current) => {
      const next = resolveChatAgentSelection(agents, current);
      return next === current ? current : next;
    });
  }, [agents, agentsQuery.isLoading, projectScope, setSelectedAgentId]);
  const utils = trpc.useUtils();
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
      showSuccess(uiText('agents.agent.created.1fabf1'));
      void utils.agentRouter.queryAgents.invalidate();
    },
    [setSelectedAgentId, showSuccess, utils.agentRouter.queryAgents],
  );
  const handleAgentImported = useCallback(
    (agentId: string) => {
      setSelectedAgentId(agentId);
      setImportAgentOpen(false);
      showSuccess(uiText('chat.agent.imported.29443c'));
      void utils.agentRouter.queryAgents.invalidate();
    },
    [setSelectedAgentId, showSuccess, utils.agentRouter.queryAgents],
  );
  const chatWorktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery(
    {
      projectId: projectScope?.projectId ?? '00000000-0000-0000-0000-000000000000',
    },
    { enabled: Boolean(projectScope), staleTime: 5_000 },
  );
  const [chatWorkspacePaths, setChatWorkspacePaths] = useState<Record<string, string>>({});
  const [chatUseWorkspace, setChatUseWorkspace] = useState(false);
  // Per-repository branch name for a new isolated worktree. Seeded from the
  // draft title's slug; a manual edit marks the repo dirty so re-seeding stops.
  const [chatWorktreeBranchNames, setChatWorktreeBranchNames] = useState<Record<string, string>>({});
  const [chatWorktreeBranchNameDirty, setChatWorktreeBranchNameDirty] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const repositories = chatWorktrees.data?.repositories;
    if (!repositories?.length) return;
    setChatWorkspacePaths((current) =>
      Object.fromEntries(
        repositories.map((repository) => [
          repository.repositoryPath,
          current[repository.repositoryPath] ??
            `__new__:${repository.worktrees.find((worktree) => worktree.isMain && !worktree.detached)?.branch ?? repository.branches[0] ?? ''}`,
        ]),
      ),
    );
  }, [chatWorktrees.data]);
  const draftTitle = getDraft('new').text;
  useEffect(() => {
    const repositories = chatWorktrees.data?.repositories;
    if (!repositories?.length) return;
    const suggestion = suggestBranchNameFromTitle(draftTitle);
    // Merge into the existing map: re-seed only repos the user hasn't edited,
    // and never overwrite an edited value. Repos that entered `repositories`
    // after mount get initialized here too.
    setChatWorktreeBranchNames((current) => {
      const next = { ...current };
      for (const repository of repositories) {
        const path = repository.repositoryPath;
        if (!chatWorktreeBranchNameDirty[path]) next[path] = suggestion;
        else if (next[path] === undefined) next[path] = '';
      }
      return next;
    });
  }, [chatWorktrees.data, draftTitle, chatWorktreeBranchNameDirty]);
  const handleWorktreeBranchNamesChange = useCallback(
    (next: Record<string, string>) => {
      // A cleared field (blank) reverts to "not dirty" so the auto-suggestion
      // can resume, matching the backend's blank -> auto-generated fallback.
      setChatWorktreeBranchNameDirty((dirty) => {
        const updated = { ...dirty };
        for (const [path, value] of Object.entries(next)) {
          if (value === chatWorktreeBranchNames[path]) continue;
          updated[path] = value.trim().length > 0;
        }
        return updated;
      });
      setChatWorktreeBranchNames(next);
    },
    [chatWorktreeBranchNames],
  );
  // Reset the isolated-worktree draft state whenever a fresh new-chat draft
  // opens, so a previous chat's branch names/dirty flags don't leak forward.
  const resetChatWorktreeBranchState = useCallback(() => {
    setChatWorktreeBranchNames({});
    setChatWorktreeBranchNameDirty({});
  }, []);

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
  const typedAllConversations = (
    projectScope
      ? scopedChatConversations
      : (globalConversations as unknown as ClientConversationListItem[]).filter((conversation) => conversation.kind !== ConversationKind.AGENCY)
  ) as ClientConversationListItem[];
  const targetIdentity = useMemo(() => {
    const map = new Map<string, { name: string }>();
    for (const agent of agents) map.set(`agent:${agent.id}`, { name: agent.name });
    for (const agency of agencies) map.set(`agency:${agency.id}`, { name: agency.name });
    return map;
  }, [agencies, agents]);

  // --- Category filtering ---
  const categoryCounts = useMemo(() => {
    const active = typedAllConversations.filter((conversation) => !conversation.archived);
    const archived = typedAllConversations.filter((conversation) => conversation.archived);
    return {
      all: active.length,
      archived: archived.length,
      'by-agent': active.length,
    } as Record<ChatCategory, number>;
  }, [typedAllConversations]);

  const filteredConversations = useMemo(() => {
    switch (chatCategory) {
      case 'archived':
        return typedAllConversations.filter((conversation) => conversation.archived);
      case 'by-agent':
        return typedAllConversations.filter((conversation) => !conversation.archived); // Sidebar groups by agent
      default:
        return typedAllConversations.filter((conversation) => !conversation.archived);
    }
  }, [chatCategory, typedAllConversations]);

  // Auto-selection and fallback should not reopen a conversation the user archived.
  const conversations = useMemo(() => typedAllConversations.filter((conversation) => !conversation.archived), [typedAllConversations]);
  const conversationIds = useMemo(() => conversations.map((conversation) => conversation.id), [conversations]);
  const [generatingConversationIds, setGeneratingConversationIds] = useState<Set<string>>(new Set());

  const unreadConversationIds = useUnreadCompletions(generatingConversationIds, activeConversationId, isWorkspaceSurfaceActive);

  useEffect(() => {
    let disposed = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const active = await trpcClient.messageRouter.queryActiveConversationGenerations.query({ conversationIds });
        if (!disposed) setGeneratingConversationIds(new Set(active.conversationIds.map(String)));
      } catch {
        // A failed status read is not a terminal run event. Preserve the last
        // confirmed state and reconcile on the next successful request.
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1_500);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [conversationIds]);

  useEffect(() => {
    if (!activeConversationId || !projectScope) return;
    const activeConversation = projectScopedConversations.find((conversation) => conversation.id === activeConversationId);
    if (activeConversation?.kind !== ConversationKind.AGENCY) return;
    navigate(projectAgenciesPath(projectScope.projectId, activeConversation.targetId ?? undefined));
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
    setChatUseWorkspace(false);
    setShellActiveConversationId(null);
    setIsDraftOpen(true);
  }, [isProjectOpening, projectOpeningIntent, projectScope, searchParams, setIsDraftOpen, setShellActiveConversationId]);

  // Auto-select the most recent conversation that already has content; otherwise open a draft.
  useEffect(() => {
    if (openInLocalDraft) return;
    if (!activeConversationId && !isDraftOpen && conversations.length > 0) {
      const preferred = pickPreferredConversation(conversations);
      if (preferred) {
        setActiveConversationId(preferred.id);
        return;
      }
      setIsDraftOpen(true);
    }
  }, [conversations, activeConversationId, isDraftOpen, openInLocalDraft, setActiveConversationId, setIsDraftOpen]);

  // If the selected conversation disappears (deleted, filtered, or project changed), fall back.
  useEffect(() => {
    // A fresh project opening owns selection until its persisted conversation arrives.
    if (openInLocalDraft && projectScope && !searchParams.has('conversation')) return;
    if (isFetchingConversations || conversationsError) return;
    if (!activeConversationId) return;

    if (typedAllConversations.find((c) => c.id === activeConversationId) || createdConversation?.id === activeConversationId) return;

    const rawConversation = projectScope
      ? projectScopedConversations.find((conversation) => conversation.id === activeConversationId)
      : (globalConversations as unknown as ClientConversationListItem[]).find((conversation) => conversation.id === activeConversationId);

    if (rawConversation?.kind === ConversationKind.AGENCY && projectScope) {
      navigate(projectAgenciesPath(projectScope.projectId, rawConversation.targetId ?? undefined));
      setActiveConversationId(null);
      return;
    }

    const preferred = pickPreferredConversation(conversations);
    if (preferred) {
      setActiveConversationId(preferred.id);
      return;
    }
    setActiveConversationId(null);
    setIsDraftOpen(true);
  }, [
    activeConversationId,
    conversations,
    createdConversation,
    globalConversations,
    conversationsError,
    typedAllConversations,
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
    : (typedAllConversations.find((c) => c.id === activeConversationId) ?? (createdConversation?.id === activeConversationId ? createdConversation : null));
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
      trpcClient.conversationRouter.updateConversation.mutate({ id: active.id, targetId: agent.id, targetName: agent.name }),
    )
      .then((result) => {
        if (disposed) return;
        const next = result as Awaited<ReturnType<typeof trpcClient.conversationRouter.updateConversation.mutate>>;
        utils.conversationRouter.queryConversationById.setData({ id: active.id }, next);
        utils.conversationRouter.queryConversations.setData({ projectId: projectScope.projectId }, (previous) =>
          previous?.map((conversation) => (conversation.id === active.id ? { ...conversation, targetId: agent.id, targetName: agent.name } : conversation)),
        );
        setCreatedConversation((current) => (current?.id === active.id ? { ...current, targetId: agent.id, targetName: agent.name } : current));
        projectSyncOrchestrator.markDirtyAndSchedule(projectScope.projectId);
      })
      .catch((error) => {
        if (!disposed) {
          setFailedAgentBinding(active.id);
          showError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      disposed = true;
    };
  }, [active, agents, failedAgentBinding, projectScope, selectedAgentId, showError, utils]);

  useEffect(() => {
    if (activeKind === ConversationKind.AGENT && activeTargetId) {
      setSelectedAgentId(activeTargetId);
    }
  }, [activeKind, activeTargetId, setSelectedAgentId]);

  // Shared by `EmptyState` and the "quick agent" side-quest composer in
  // `ActiveChatPane` (03.7): both create a fresh AGENT conversation and hand
  // off the first message via `pendingInitialSend`.
  const startAgentConversation = useCallback(
    async (agentId: string, text: string, attachments: ChatComposerAttachment[], command?: CommandInvocation) => {
      const selectedAgent = agents.find((agent) => agent.id === agentId) ?? null;
      if (!selectedAgent) {
        showError(uiText('chat.the.selected.agent.is.unavailable.c765fe'));
        return;
      }

      const uploaded = await uploadAttachments(attachments, showError);
      if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) return;
      if (uploaded.length < attachments.length) {
        showInfo(
          uiText('chat.attachment.s.failed.to.upload.a10a5e', {
            value0: attachments.length - uploaded.length,
          }),
        );
      }

      const baseBranches = buildNewWorktreeBaseBranches(chatUseWorkspace, chatWorktrees.data?.repositories ?? [], chatWorkspacePaths);
      const branchNames = buildNewWorktreeBranchNames(chatUseWorkspace, chatWorktrees.data?.repositories ?? [], chatWorktreeBranchNames);
      const next = await create.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId: selectedAgent.id,
        targetName: selectedAgent.name,
        title: titleFromPrompt(text, attachments),
        ...(projectScope ? { projectId: projectScope.projectId } : {}),
        ...(projectScope && (chatWorktrees.data?.repositories.length ?? 0) > 0
          ? {
              workspace: chatUseWorkspace
                ? {
                    mode: 'isolated' as const,
                    baseBranches,
                    ...(branchNames ? { branchNames } : {}),
                  }
                : { mode: 'current' as const },
            }
          : {}),
      });

      setCreatedConversation(next as unknown as ClientConversationListItem);
      setPendingInitialSend({
        conversationId: next.id,
        text,
        attachments: uploaded.length > 0 ? uploaded : undefined,
        command,
      });
      setIsDraftOpen(false);
      setActiveConversationId(next.id);
      resetChatWorktreeBranchState();
    },
    [
      agents,
      chatUseWorkspace,
      chatWorkspacePaths,
      chatWorktreeBranchNames,
      chatWorktrees.data,
      create,
      projectScope,
      resetChatWorktreeBranchState,
      setActiveConversationId,
      setIsDraftOpen,
      setPendingInitialSend,
      showError,
      showInfo,
    ],
  );

  const handleStartDraftSend = useCallback(
    async (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null, command?: CommandInvocation) => {
      if (!target || target.kind !== 'agent') {
        showError(uiText('chat.choose.an.agent.to.start.the.conversation.9842d3'));
        return;
      }
      await startAgentConversation(target.id, text, attachments, command);
    },
    [showError, startAgentConversation],
  );

  const handleStartAgentDraft = useCallback(() => {
    setChatUseWorkspace(false);
    resetChatWorktreeBranchState();
    handleStartDraft();
  }, [handleStartDraft, resetChatWorktreeBranchState]);

  const handleStartAgentDraftInWorktree = useCallback(() => {
    // The picker already contains the user-selected bases and branch names.
    // Preserve them when confirming; reset only when opening a fresh draft.
    setChatUseWorkspace(true);
    handleStartDraft();
  }, [handleStartDraft]);

  useEffect(() => {
    const onNewChat = () => {
      setChatUseWorkspace(false);
      resetChatWorktreeBranchState();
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
  }, [handleStartDraft, projectScope, resetChatWorktreeBranchState, setSearchParams]);

  // Row actions always target the selected row. Inactive exports wait for its pane to load.
  const handleSidebarConversationAction = useCallback(
    (conversationId: string, action: 'share' | 'rename' | 'delete' | 'archive' | 'unarchive' | ChatAction) => {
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
      if (action === 'archive' || action === 'unarchive') {
        update.mutate(
          { id: conversationId, archived: action === 'archive' },
          {
            onSuccess: () => {
              if (action === 'archive' && activeConversationId === conversationId) setActiveConversationId(null);
              showInfo(action === 'archive' ? uiText('chat.conversation.archived.d67db6') : uiText('chat.conversation.unarchived.3dcaba'));
            },
            onError: (err) => showError(err.message ?? uiText('chat.could.not.update.the.conversation.08171f')),
          },
        );
        return;
      }
      const target = typedAllConversations.find((conversation) => conversation.id === conversationId);
      const title = target?.title?.trim() || conversationId;
      if (!window.confirm(uiText('chat.delete.conversation.its.history.will.be.permanently.deleted.957ffb', { value0: title }))) return;
      remove.mutate(
        { id: conversationId },
        {
          onSuccess: () => {
            if (activeConversationId === conversationId) setActiveConversationId(null);
            showInfo(uiText('chat.conversation.deleted.057296'));
          },
          onError: (err) => showError(err.message ?? uiText('chat.could.not.delete.the.conversation.466186')),
        },
      );
    },
    [
      activeConversationId,
      typedAllConversations,
      remove,
      setActiveConversationId,
      showError,
      showInfo,
      update.mutate,
      handleManageAgent,
      handleSelectConversation,
    ],
  );

  const handleRenameConfirm = (nextTitle: string) => {
    if (!renameTarget) return;
    setRenameError(null);
    update.mutate(
      { id: renameTarget.id, title: nextTitle },
      {
        onSuccess: () => {
          setRenameTarget(null);
          showSuccess(uiText('chat.conversation.renamed.937495'));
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
    const worktreeRepositories = projectScope ? (chatWorktrees.data?.repositories ?? []) : [];
    const invalidBranchRepos = invalidWorktreeBranchRepos(worktreeRepositories, chatWorktreeBranchNames);
    const worktreeDisabledReason =
      invalidBranchRepos.length > 0
        ? uiText('chat.invalid.branch.name.in.429ed0', {
            value0: invalidBranchRepos.map((repository) => repository.repositoryRelativePath).join(', '),
          })
        : undefined;
    // One prop set drives both lateralities: the left `ChatSidebar` shell and
    // the shell-less `ChatConversationList` docked in the right side panel.
    const listProps = {
      archived: chatCategory === 'archived',
      isLoadingInitial: isLoadingSidebarConversations && filteredConversations.length === 0,
      conversations: filteredConversations as unknown as ConversationListItemResponse[],
      generatingConversationIds,
      unreadConversationIds,
      activeId: isDraftOpen ? null : activeConversationId,
      onSelect: handleSelectConversation,
      onNewConversation: handleStartAgentDraft,
      onNewConversationInWorktree: projectScope && worktreeRepositories.length ? handleStartAgentDraftInWorktree : undefined,
      worktreeCreationDisabled: Boolean(worktreeDisabledReason),
      worktreeCreationDisabledReason: worktreeDisabledReason,
      worktreeBasePicker:
        projectScope && worktreeRepositories.length ? (
          <NewChatWorktreeBasePicker
            repositories={worktreeRepositories}
            values={chatWorkspacePaths}
            onValuesChange={setChatWorkspacePaths}
            branchNames={chatWorktreeBranchNames}
            onBranchNamesChange={handleWorktreeBranchNamesChange}
          />
        ) : undefined,
      onConversationAction: handleSidebarConversationAction,
      activeConversationMenu: { ...activeConversationMenu, canInspect: Boolean(projectScope?.projectId) },
      targetIdentity,
      groupByAgent: chatCategory === 'by-agent',
      header: sidebarHeader,
      renderThreadChildren:
        projectScope && chatCategory !== 'archived'
          ? (conversationId: string) => <ThreadAccessPanel conversationId={conversationId} onSelectParent={() => handleSelectConversation(conversationId)} />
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
          <nav
            aria-label={uiText('work.threads')}
            data-chat-conversation-index
            style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}
          >
            {body}
          </nav>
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
    if (isDraftOpen || (optimisticSend && !active)) {
      return (
        <div className="flex-1 flex flex-col min-h-0">
          <EmptyState
            pendingSend={optimisticSend}
            onSend={async (text, attachments, target, command) => {
              // Show the user's message + a preparing indicator immediately, before
              // the create round-trip. Cleared once the real conversation pane mounts.
              if (text.trim() || attachments.length > 0) {
                setOptimisticSend({ text: text.trim(), attachments, agentId: target?.kind === 'agent' ? target.id : (selectedAgentId ?? null) });
              }
              try {
                await handleStartDraftSend(text, attachments, target, command);
                clearDraft('new');
              } catch (error) {
                // Creation failed: drop the optimistic transcript so the user can retry.
                setOptimisticSend(null);
                throw error;
              }
            }}
            agents={agents}
            selectedAgentId={selectedAgentId}
            onSelectedAgentChange={setSelectedAgentId}
            allowedAgentIds={projectScope ? agents.map((agent) => agent.id) : undefined}
            draftValue={getDraft('new').text}
            onDraftValueChange={(text) => setDraft('new', text, getDraft('new').attachments)}
            draftAttachments={getDraft('new').attachments}
            onDraftAttachmentsChange={(attachments) => setDraft('new', getDraft('new').text, attachments)}
            projectScope={projectScope}
            agentSetupActions={agentSetupActions}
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
          onToastInfo={showInfo}
          onToastError={showError}
          onToastSuccess={showSuccess}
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
          onActivityOpenChange={(open) => setActivityConversationId(open ? active.id : null)}
          agentSetupActions={agentSetupActions}
        />
      );
    }

    return null;
  };

  const mainColumnClassName = projectScope ? mainClassName : `${mainClassName} flex flex-col min-h-0`;

  return (
    <WorkspaceShellOrFrame embedded={embeddedInWorkShell}>
      {!hideContextNav && <ChatContextNav activeCategory={chatCategory} onCategoryChange={setInternalChatCategory} counts={categoryCounts} />}
      <div data-work-surface="chat" style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
        {conversationListPlacement === 'left' ? (
          <SidebarSlide hidden={leftSidebarHidden} side="left" fluidWidth>
            {renderSidebar()}
          </SidebarSlide>
        ) : null}
        {/* `external`: the list is portaled into the Work right panel's
            conversations section, so render it here without a SidebarSlide. */}
        {conversationListPlacement === 'external' ? renderSidebar() : null}
        <div className={mainColumnClassName} data-work-main>
          {!projectScope && <GlobalWorkspaceNotice surface="chat" />}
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
            <h1 className="lk-sr-only">{projectScope ? `${uiText('work.currentThread')} · ${projectScope.project.name}` : 'Chat'}</h1>
            {renderMainPane()}
          </main>
        </div>
        {conversationListPlacement === 'right' ? (
          <SidebarSlide hidden={leftSidebarHidden} side="right" fluidWidth>
            {renderSidebar()}
          </SidebarSlide>
        ) : null}
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
      <ShareDialog
        isOpen={Boolean(shareConversationId)}
        conversationId={shareConversationId ?? ''}
        onClose={() => setShareConversationId(null)}
        onToast={showSuccess}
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

export function NewChatWorktreeBasePicker({
  repositories,
  values,
  onValuesChange,
  branchNames,
  onBranchNamesChange,
}: {
  repositories: ChatWorkspaceRepository[];
  values: Record<string, string>;
  onValuesChange: (value: Record<string, string>) => void;
  branchNames: Record<string, string>;
  onBranchNamesChange: (value: Record<string, string>) => void;
}) {
  const [selectedRepositoryPath, setSelectedRepositoryPath] = useState(repositories[0]?.repositoryPath ?? '');
  const selectedRepository = repositories.find((repository) => repository.repositoryPath === selectedRepositoryPath) ?? repositories[0];
  const selectedBranch = (values[selectedRepository?.repositoryPath ?? ''] ?? '').replace(/^__new__:/, '');
  const rawBranchName = branchNames[selectedRepository?.repositoryPath ?? ''] ?? '';
  const sanitizedBranchName = sanitizeGitBranchName(rawBranchName);
  const branchNameInvalid = rawBranchName.trim().length > 0 && sanitizedBranchName.length === 0;
  const branchNameNormalized = rawBranchName.trim().length > 0 && sanitizedBranchName !== rawBranchName.trim();
  const isRepositoryNameInvalid = (repository: ChatWorkspaceRepository): boolean => {
    const raw = (branchNames[repository.repositoryPath] ?? '').trim();
    return raw.length > 0 && sanitizeGitBranchName(raw).length === 0;
  };
  const invalidOtherRepos = repositories.filter(
    (repository) => repository.repositoryPath !== selectedRepository?.repositoryPath && isRepositoryNameInvalid(repository),
  );

  if (!selectedRepository) return null;

  return (
    <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
      {repositories.length > 1 ? (
        <label
          style={{
            display: 'grid',
            gap: 4,
            minWidth: 0,
            color: 'var(--lk-fg-3)',
            fontSize: 10.5,
          }}
        >
          {uiText('chat.repository.074421')}
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('chat.repository.for.the.new.worktree.2798fa')}
            value={selectedRepository.repositoryPath}
            onChange={(event) => setSelectedRepositoryPath(event.target.value)}
            style={{ fontSize: 11.5 }}
          >
            {repositories.map((repository) => (
              <option key={repository.repositoryPath} value={repository.repositoryPath}>
                {isRepositoryNameInvalid(repository)
                  ? uiText('chat..a6256e', {
                      value0: repository.repositoryRelativePath,
                    })
                  : repository.repositoryRelativePath}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label
        style={{
          display: 'grid',
          gap: 4,
          minWidth: 0,
          color: 'var(--lk-fg-3)',
          fontSize: 10.5,
        }}
      >
        {uiText('components.base.branch.1a0c3c')}
        {repositories.length === 1 ? ` · ${selectedRepository.repositoryRelativePath}` : ''}
        <select
          className="lk-select lk-control-compact"
          aria-label={uiText('chat.base.branch.for.9d246a', {
            value0: selectedRepository.repositoryRelativePath,
          })}
          value={selectedBranch}
          onChange={(event) =>
            onValuesChange({
              ...values,
              [selectedRepository.repositoryPath]: `__new__:${event.target.value}`,
            })
          }
          style={{ fontSize: 11.5 }}
        >
          {selectedRepository.branches.map((branch) => (
            <option key={branch} value={branch}>
              {branch}
            </option>
          ))}
        </select>
      </label>
      <label
        style={{
          display: 'grid',
          gap: 4,
          minWidth: 0,
          color: 'var(--lk-fg-3)',
          fontSize: 10.5,
        }}
      >
        {uiText('chat.branch.name.5528c2')}
        <input
          className="lk-input"
          aria-label={uiText('chat.branch.name.for.163c65', {
            value0: selectedRepository.repositoryRelativePath,
          })}
          aria-invalid={branchNameInvalid}
          aria-describedby="lk-worktree-branch-hint"
          value={rawBranchName}
          placeholder="ex.: minha-feature"
          maxLength={100}
          onChange={(event) =>
            onBranchNamesChange({
              ...branchNames,
              [selectedRepository.repositoryPath]: event.target.value,
            })
          }
          style={{
            width: '100%',
            height: 30,
            padding: '2px 8px',
            fontSize: 11.5,
            boxSizing: 'border-box',
            border: branchNameInvalid ? '1px solid var(--lk-err)' : undefined,
          }}
        />
        {branchNameInvalid ? (
          <span id="lk-worktree-branch-hint" role="alert" style={{ color: 'var(--lk-err)', fontSize: 10, lineHeight: 1.35 }}>
            {uiText('chat.invalid.git.branch.name.use.letters.numbers.hyphens.or.f129af')}
          </span>
        ) : branchNameNormalized ? (
          <span id="lk-worktree-branch-hint" style={{ color: 'var(--lk-fg-3)', fontSize: 10, lineHeight: 1.35 }}>
            {uiText('chat.will.be.created.as.3513f8')}
            {sanitizedBranchName}”.
          </span>
        ) : rawBranchName.trim().length === 0 ? (
          <span id="lk-worktree-branch-hint" style={{ color: 'var(--lk-fg-3)', fontSize: 10, lineHeight: 1.35 }}>
            {uiText('chat.leave.blank.to.generate.a.managed.name.automatically.d613be')}
          </span>
        ) : (
          <span id="lk-worktree-branch-hint" />
        )}
      </label>
      {repositories.length > 1 ? (
        <span style={{ color: 'var(--lk-fg-3)', fontSize: 10, lineHeight: 1.35 }}>
          {repositories.length} {uiText('chat.repositories.will.be.isolated.select.another.repository.above.to.781c19')}
        </span>
      ) : null}
      {invalidOtherRepos.length > 0 ? (
        <span role="alert" style={{ color: 'var(--lk-err)', fontSize: 10, lineHeight: 1.35 }}>
          {uiText('chat.invalid.branch.name.in.62c2ee')} {invalidOtherRepos.map((repository) => repository.repositoryRelativePath).join(', ')}.
        </span>
      ) : null}
    </div>
  );
}

const activityOverlayStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 12,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

export type ChatWorkspaceRepository = {
  repositoryPath: string;
  repositoryRelativePath: string;
  branches: string[];
  worktrees: Array<{
    worktreePath: string;
    branch: string;
    detached: boolean;
    isMain: boolean;
    assignedTo: Array<{ id: string }>;
  }>;
};

export function buildNewWorktreeBaseBranches(
  enabled: boolean,
  repositories: ChatWorkspaceRepository[],
  values: Record<string, string>,
): Record<string, string> | undefined {
  if (!enabled) return undefined;
  return repositories.reduce<Record<string, string>>((result, repository) => {
    const selected = values[repository.repositoryPath] ?? '';
    if (selected.startsWith('__new__:')) result[repository.repositoryPath] = selected.slice('__new__:'.length);
    return result;
  }, {});
}

/**
 * Builds the per-repository branch names for a new isolated workspace,
 * sanitizing each value. Repositories with a blank/unusable name are omitted so
 * the backend falls back to an auto-generated managed branch. Returns undefined
 * when the workspace toggle is off, or an empty object when no repo has a name.
 */
export function buildNewWorktreeBranchNames(
  enabled: boolean,
  repositories: ChatWorkspaceRepository[],
  branchNames: Record<string, string>,
): Record<string, string> | undefined {
  if (!enabled) return undefined;
  return repositories.reduce<Record<string, string>>((result, repository) => {
    const sanitized = sanitizeGitBranchName(branchNames[repository.repositoryPath] ?? '');
    if (sanitized) result[repository.repositoryPath] = sanitized;
    return result;
  }, {});
}

/**
 * Every repository's branch name must be either blank (auto-generated fallback)
 * or sanitize to a non-empty value. A name that becomes empty after
 * sanitization (only forbidden characters) blocks creation.
 */
export function areWorktreeBranchNamesValid(repositories: ChatWorkspaceRepository[], branchNames: Record<string, string>): boolean {
  return invalidWorktreeBranchRepos(repositories, branchNames).length === 0;
}

/** Repositories whose (non-blank) branch name sanitizes to an empty string. */
export function invalidWorktreeBranchRepos(repositories: ChatWorkspaceRepository[], branchNames: Record<string, string>): ChatWorkspaceRepository[] {
  return repositories.filter((repository) => {
    const raw = (branchNames[repository.repositoryPath] ?? '').trim();
    return raw.length > 0 && sanitizeGitBranchName(raw).length === 0;
  });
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
    <div className="lk-conversation-reading" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
      <section
        style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          minHeight: 0,
          minWidth: 0,
          padding: '32px clamp(16px, 4vw, 48px)',
          display: 'flex',
          justifyContent: 'center',
        }}
        aria-label={uiText('chat.conversation.messages.0c3607')}
      >
        <div
          style={{
            width: '100%',
            maxWidth: CHAT_CONTENT_MAX_WIDTH,
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--lk-chat-message-gap, 22px)',
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <UserMsg text={body} />
          </div>
          <StreamingIndicator phase="connecting" />
        </div>
      </section>
    </div>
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
  onActivityOpenChange?: (open: boolean) => void;
  agentSetupActions?: {
    onCreateAgent?: () => void;
    onImportAgent?: () => void;
  };
}

const chatColumnStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  position: 'relative',
};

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
  onActivityOpenChange,
  agentSetupActions,
  surfaceActive = true,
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
    enabled: Boolean(surfaceActive && selectedAssistant && shouldWarmAcpInChat(selectedAssistant as ChatAgent) && warmAgentId && projectId),
  });
  const {
    messages,
    contextCheckpoints,
    streaming,
    isGenerating,
    send,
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
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery(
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
        const snapshot: ClientConversationResponse = {
          id: conversation.id,
          title: conversation.title,
          kind: conversation.kind,
          surface: conversation.surface,
          targetId: conversationTargetId ?? '',
          targetName: typeof conversation.targetName === 'string' ? conversation.targetName : null,
          pinned: conversation.pinned,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
          messages,
          contextCheckpoints: [],
          transitions: [],
        };
        if (action === 'export-json') exportConversationAsJson(snapshot as unknown as ConversationResponse);
        else exportConversationAsMarkdown(snapshot as unknown as ConversationResponse);
        onToastSuccess(uiText('chat.export.started.54f35b'));
      }
    },
    [
      conversation.createdAt,
      conversation.id,
      conversation.kind,
      conversation.pinned,
      conversation.surface,
      conversation.targetName,
      conversation.title,
      conversation.updatedAt,
      conversationTargetId,
      messages,
      onActivityOpenChange,
      onManageAgent,
      onToastSuccess,
    ],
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
      <div
        className={paneChromeClassName}
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
          position: 'relative',
        }}
      >
        <AgencyConversationExecutionPanel
          agencyId={conversationTargetId}
          agencyName={resolvedTargetName}
          linkedTaskId={resolvedLinkedTaskId}
          conversationTitle={conversation.title}
          conversationCreatedAt={conversation.createdAt}
          projectId={projectScope?.projectId ?? null}
        />
        {activityOpen && projectId && (
          <div style={activityOverlayStyle}>
            <ConversationActivity
              projectId={projectId}
              conversationId={conversation.id}
              messages={messages}
              overlay
              onClose={() => onActivityOpenChange?.(false)}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <ActiveChatPaneWithChanges
      conversation={conversation}
      conversationTargetId={conversationTargetId}
      resolvedTargetName={resolvedTargetName}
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
      onActivityClose={() => onActivityOpenChange?.(false)}
      agentSetupActions={agentSetupActions}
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
  contextCheckpoints,
  streaming,
  error,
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
  onActivityClose,
  agentSetupActions,
}: {
  conversation: ClientConversationListItem;
  conversationTargetId: string | undefined;
  resolvedTargetName: string | null;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — messages shape varies by source
  messages: any[];
  contextCheckpoints: import('@/server/shared/types/message-generation.type').ConversationContextCheckpoint[];
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — streaming state from useConversationStream
  streaming: any;
  // biome-ignore lint/suspicious/noExplicitAny: internal passthrough — error shape from hook
  error: any;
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
  onActivityClose: () => void;
  agentSetupActions?: {
    onCreateAgent?: () => void;
    onImportAgent?: () => void;
  };
}) {
  const projectId = projectScope?.projectId ?? null;
  const workspaceProjectId = projectId ?? conversation.projectId ?? null;
  const requiresLocalWorkspace = Boolean(workspaceProjectId && !conversation.workspaceSelection);
  const [localWorkspaceReadyFor, setLocalWorkspaceReadyFor] = useState<string | null>(null);
  const setLocalWorkspaceReady = useCallback((ready: boolean) => setLocalWorkspaceReadyFor(ready ? conversation.id : null), [conversation.id]);
  const workspaceBlocked = requiresLocalWorkspace && localWorkspaceReadyFor !== conversation.id;
  const chatContent = (
    <div style={chatColumnStyle}>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}
      >
        {isLoading && (
          <p role="status" className="px-5 py-2 text-sm text-center">
            {uiText('chat.history.loading')}
          </p>
        )}
        <MessagesList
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
            } as unknown as ConversationResponse
          }
          streaming={streaming}
          onRespondToAcpUserPrompt={respondToAcpUserPrompt}
          onEditUserMessage={(messageId, nextText) =>
            void send(nextText, undefined, undefined, {
              editFromMessageId: messageId,
            })
          }
        />
        <ClosedRunInput key={`closed-input:${conversation.id}`} conversationId={conversation.id} />

        {error && (
          <div className="px-5 py-1.5 text-[11.5px] text-err text-center" role="alert">
            <span>{error.message}</span>
            {resend && (
              <button type="button" className="ml-2 underline font-semibold" onClick={() => void resend()}>
                {uiText('components.resend.7ab7bf')}
              </button>
            )}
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
          value={draftValue}
          onValueChange={onDraftValueChange}
          attachments={draftAttachments}
          onAttachmentsChange={onDraftAttachmentsChange}
          onSend={async (text, attachments, command) => {
            if (workspaceBlocked || agentStatus !== 'ready' || updateConversation.isPending) return;
            const untitled = messages.length === 0 && conversation.title === uiText('chat.new.conversation.09adc6');
            if ((!conversationTargetId && selectedAssistant) || untitled) {
              await updateConversation.mutateAsync({
                id: conversation.id,
                ...(!conversationTargetId && selectedAssistant ? { targetId: selectedAssistant.id, targetName: selectedAssistant.name } : {}),
                ...(untitled ? { title: titleFromPrompt(text, attachments) } : {}),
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
                ...(!conversationTargetId && selectedAssistant ? { targetId: selectedAssistant.id, targetName: selectedAssistant.name } : {}),
                ...(untitled ? { title: titleFromPrompt(text, attachments) } : {}),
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
          generating={isGenerating}
          disabled={workspaceBlocked || isLoading || agentStatus !== 'ready' || updateConversation.isPending}
          projectId={projectScope?.projectId ?? null}
          fileCandidates={promptFileCandidates}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onAgentChange={(agentId) => void handleComposerAgentChange(agentId)}
          agentSelectionDisabled={isLoading || updateConversation.isPending}
          onCreateAgent={agentSetupActions?.onCreateAgent}
          onImportAgent={agentSetupActions?.onImportAgent}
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
          nativeAudioInput={!acpProvider && Boolean(selectedAssistant?.model?.inputModalities?.includes('audio'))}
          contextWindow={{
            conversationId: conversation.id,
            usage: resolveChatContextUsage({ messages, streaming, checkpoints: contextCheckpoints }),
            fallbackContextWindow: resolveChatContextWindow(selectedAssistant, agents),
          }}
        />

        {activityOpen && projectId && (
          <div style={activityOverlayStyle}>
            <ConversationActivity
              projectId={projectId}
              conversationId={conversation.id}
              messages={messages}
              live={streaming !== null}
              overlay
              onClose={onActivityClose}
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={paneChromeClassName}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        position: 'relative',
      }}
    >
      {chatContent}
    </div>
  );
}

interface EmptyStateProps {
  pendingSend?: { text: string; attachments: ChatComposerAttachment[] } | null;
  onSend: (text: string, attachments: ChatComposerAttachment[], target?: AgentAgencyPickerValue | null, command?: CommandInvocation) => void | Promise<void>;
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
}: EmptyStateProps) {
  const allowedAgents = useMemo(() => (allowedAgentIds ? agents.filter((agent) => allowedAgentIds.includes(agent.id)) : agents), [agents, allowedAgentIds]);
  const selectedAgent = selectedAgentId;
  const target: AgentAgencyPickerValue | null = selectedAgent ? { kind: 'agent', id: selectedAgent } : null;
  const resolvedAgent = useMemo(() => (selectedAgent ? (agents.find((a) => a.id === selectedAgent) ?? null) : null), [agents, selectedAgent]);
  const acpProvider = resolvedAgent && isAcpAgent(resolvedAgent) ? getPrimaryAcpProvider(resolvedAgent) : null;
  const showAcpOptions = resolvedAgent ? shouldExposeAcpOptionsInChat(resolvedAgent) : false;

  // Temporary conversationId for the warm session — released automatically when EmptyState unmounts.
  const draftConversationId = useMemo(() => crypto.randomUUID(), []);
  const acpWarm = useAcpWarmSession({
    projectId: projectScope?.projectId ?? null,
    conversationId: draftConversationId,
    agentId: selectedAgent,
    workspaceCwd: projectScope?.project?.localFolderPath ?? undefined,
    enabled: Boolean(resolvedAgent && shouldWarmAcpInChat(resolvedAgent) && selectedAgent && projectScope?.projectId),
  });

  return (
    <div
      className={paneChromeClassName}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        position: 'relative',
      }}
    >
      {pendingSend ? (
        <OptimisticSendingPane text={pendingSend.text} attachmentCount={pendingSend.attachments.length} />
      ) : (
        <div
          className={emptyStateClassName}
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
          }}
          aria-hidden="true"
        />
      )}

      <ChatComposer
        disabled={Boolean(pendingSend)}
        generating={Boolean(pendingSend)}
        value={draftValue}
        onValueChange={onDraftValueChange}
        attachments={draftAttachments}
        onAttachmentsChange={onDraftAttachmentsChange}
        onSend={async (text, attachments, command) => {
          if (!target) return;
          await onSend(text, attachments, target, command);
        }}
        agents={allowedAgents}
        selectedAgentId={selectedAgent}
        onAgentChange={onSelectedAgentChange}
        onCreateAgent={agentSetupActions?.onCreateAgent}
        onImportAgent={agentSetupActions?.onImportAgent}
        acpProvider={acpProvider && acpWarm.providerName ? { ...acpProvider, name: acpWarm.providerName } : acpProvider}
        showAcpOptions={showAcpOptions}
        acpAgentId={selectedAgent}
        acpDiscovery={acpWarm.discovery}
        acpWarmStatus={acpWarm.status}
        acpWarmSessionId={acpWarm.warmSessionId}
        acpConversationId={draftConversationId}
        onAcpRefresh={acpWarm.refresh}
        onAcpDiscoveryUpdate={acpWarm.patchDiscovery}
        nativeAudioInput={!acpProvider && Boolean(resolvedAgent?.model?.inputModalities?.includes('audio'))}
        projectId={projectScope?.projectId ?? null}
        workspaceControl={workspaceControl}
      />
    </div>
  );
}
