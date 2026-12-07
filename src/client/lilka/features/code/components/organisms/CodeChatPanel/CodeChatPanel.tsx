import lilkaLogo from '@brand/logo-mark.jpeg';
import {
  type CSSProperties,
  type KeyboardEvent,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { resolveChatAgentSelection } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import type { PromptFileCandidate } from '@/client/lilka/components/molecules/PromptAssist';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatComposer, type ChatComposerAttachment, type CommandInvocation } from '@/client/lilka/features/chat/components/ChatComposer';
import { GoalBar } from '@/client/lilka/features/chat/components/GoalBar';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList';
import { uploadAttachments } from '@/client/lilka/features/chat/uploadAttachments';
import { useCoworkWorkspace } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { useCodeChatTarget } from '@/client/lilka/features/code/hooks/useCodeChatTarget';
import { NewAgentDialog } from '@/client/lilka/features/console/views/AgentsView/NewAgentDialog';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { WorkshopImportDialog } from '@/client/lilka/features/workshop/WorkshopImportDialog';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { useAcpWarmSession } from '@/client/lilka/hooks/useAcpWarmSession';
import { getFileContextDropResult } from '@/client/lilka/hooks/useAttachments';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { getPrimaryAcpProvider, isAcpAgent } from '@/client/lilka/utils/agentPresentation';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

const CODE_CHAT_SIDE_MIN_WIDTH = 320;
const CODE_CHAT_SIDE_MAX_WIDTH = 680;
const CODE_CHAT_BOTTOM_MIN_HEIGHT = 220;
const CODE_CHAT_BOTTOM_MAX_HEIGHT = 520;

function attachmentExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

function toComposerAttachment(name: string, path: string): ChatComposerAttachment {
  const cleanName = name.trim() || path;
  return { id: `attachment:${path}`, name: cleanName, extension: attachmentExtension(cleanName), size: 0, path };
}

const asideStyle: CSSProperties = {
  width: 400,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  position: 'relative',
  maxWidth: '100%',
};

const centeredHintStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 18,
  minHeight: 0,
};

const streamingRowStyle: CSSProperties = {
  display: 'flex',
  gap: 6,
  margin: '0 14px 10px',
  padding: 8,
  background: 'var(--lk-bg-2)',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  alignItems: 'center',
  minWidth: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export interface CodeComposeRequest {
  prompt?: string;
  attachmentPath?: string;
  nonce: number;
}

export interface CodeChatPanelProps {
  onActiveTargetChange?: (name: string | null) => void;
  dock?: 'left' | 'right' | 'bottom';
  projectScope?: ProjectScope | null;
  harnessConversationId?: string | null;
  /** Returns to the project chat list when Cowork is embedded in a project. */
  onBack?: () => void;
  /** Lets an embedded Cowork conversation collapse only its adjacent list. */
  onToggleList?: () => void;
  listCollapsed?: boolean;
  onStreamingChange?: (isStreaming: boolean) => void;
  /** Cowork's adjacent list is toggled, so its fixed conversation panel does not need a second resize divider. */
  resizable?: boolean;
  /** Pre-fills the composer / attaches a file, triggered by document viewers. */
  composeRequest?: CodeComposeRequest | null;
  onComposeHandled?: () => void;
}

/**
 * CodeChatPanel — right-hand dockable chat column. Agent conversations are
 * persisted rows shared with the main Chat (`useConversationStream` +
 * `MessagesList`): picking an agent via the inline `AgentPicker` resolves
 * (creates or reuses) a normal `AGENT`-kind conversation for the current
 * project scope, so it also appears in `ChatPage`/`ChatSidebar`'s history.
 */
export function CodeChatPanel({
  onActiveTargetChange,
  dock = 'right',
  projectScope = null,
  harnessConversationId = null,
  onBack,
  onToggleList,
  listCollapsed = false,
  onStreamingChange,
  resizable = true,
  composeRequest = null,
  onComposeHandled,
}: CodeChatPanelProps) {
  const { projectRoot } = useProject();
  const workspaceContext = useMemo(() => (projectRoot ? { currentPath: projectRoot } : undefined), [projectRoot]);
  const { selection, activeConversationId, isResolving, resolveError, startChat, openConversation } = useCodeChatTarget(projectScope);
  const projectConversationsQuery = trpc.conversationRouter.queryConversations.useQuery(
    { projectId: projectScope?.projectId },
    {
      enabled: Boolean(harnessConversationId),
    },
  );
  const allowedAgentIds = useMemo(() => (projectScope?.linkedAgents.length ? projectScope.linkedAgents.map((agent) => agent.id) : undefined), [projectScope]);
  const { panelSizes, setPanelSize } = useWorkspaceChrome();
  const cowork = useCoworkWorkspace();
  const [input, setInput] = useState('');
  const promptFileCandidates = useRootPromptFileCandidates('code', {
    includeGitIgnoredFilter: false,
    promptValue: input,
    projectRoot: projectRoot || undefined,
    projectRootRequired: !!projectScope,
  });
  const [localAttachments, setLocalAttachments] = useState<ChatComposerAttachment[]>([]);
  const composerAttachments = cowork?.draftAttachments ?? localAttachments;
  const setComposerAttachments = cowork?.setDraftAttachments ?? setLocalAttachments;
  const updateComposerAttachments = useCallback(
    (value: ChatComposerAttachment[] | ((prev: ChatComposerAttachment[]) => ChatComposerAttachment[])) => {
      if (typeof value === 'function') {
        setComposerAttachments((prev) => value(prev));
        return;
      }
      setComposerAttachments(value);
    },
    [setComposerAttachments],
  );
  const [_isChatStreaming, setIsChatStreaming] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [resizing, setResizing] = useState(false);
  const resizeStartRef = useRef<{ x: number; y: number; size: number } | null>(null);

  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [importAgentOpen, setImportAgentOpen] = useState(false);
  const utils = trpc.useUtils();

  const handleStreamingChange = useCallback(
    (isStreaming: boolean) => {
      setIsChatStreaming(isStreaming);
      onStreamingChange?.(isStreaming);
    },
    [onStreamingChange],
  );

  useEffect(() => () => onStreamingChange?.(false), [onStreamingChange]);

  useEffect(() => {
    if (!harnessConversationId) return;
    const conversation = (projectConversationsQuery.data ?? []).find((item) => item.id === harnessConversationId);
    if (!conversation) return;
    openConversation(conversation);
    if (conversation.targetId) setSelectedAgentId(conversation.targetId);
  }, [harnessConversationId, openConversation, projectConversationsQuery.data]);

  useEffect(() => {
    cowork?.setResolvedConversationId(activeConversationId);
  }, [activeConversationId, cowork]);

  // Load agents for the picker
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });

  const agents = useMemo(() => {
    const all = agentsQuery.data ?? [];
    if (!allowedAgentIds) return all;
    return all.filter((agent) => allowedAgentIds.includes(agent.id));
  }, [agentsQuery.data, allowedAgentIds]);

  useEffect(() => {
    if (agentsQuery.isLoading || agents.length === 0) return;
    const resolvedId = resolveChatAgentSelection(agents, selectedAgentId);
    if (!resolvedId) return;

    if (resolvedId !== selectedAgentId) {
      setSelectedAgentId(resolvedId);
      if (!harnessConversationId) {
        const agent = agents.find((item) => item.id === resolvedId);
        if (agent) startChat(agent as never);
      }
      return;
    }

    if (!selection && !activeConversationId && !isResolving && !harnessConversationId) {
      const agent = agents.find((item) => item.id === resolvedId);
      if (agent) startChat(agent as never);
    }
  }, [activeConversationId, agents, agentsQuery.isLoading, harnessConversationId, isResolving, selectedAgentId, selection, startChat]);

  // Resolve the selected agent for ACP
  const selectedAgent = useMemo(() => {
    if (!selectedAgentId) return null;
    return agents.find((a) => a.id === selectedAgentId) ?? null;
  }, [selectedAgentId, agents]);

  const acpProvider = useMemo(() => {
    if (!selectedAgent || !isAcpAgent(selectedAgent)) return null;
    return getPrimaryAcpProvider(selectedAgent);
  }, [selectedAgent]);

  const draftConversationId = useMemo(() => crypto.randomUUID(), []);
  const draftAcpWarm = useAcpWarmSession({
    projectId: projectScope?.projectId ?? null,
    conversationId: draftConversationId,
    agentId: selectedAgentId,
    workspaceCwd: projectRoot ?? undefined,
    enabled: Boolean(acpProvider && selectedAgentId && projectScope?.projectId),
  });

  // When agent selection changes, start the chat
  const handleAgentChange = useCallback(
    (agentId: string) => {
      setSelectedAgentId(agentId);
      const agent = agents.find((a) => a.id === agentId);
      if (agent) startChat(agent as never);
    },
    [agents, startChat],
  );

  const sideWidth = clamp(panelSizes.codeChatSide ?? 400, CODE_CHAT_SIDE_MIN_WIDTH, CODE_CHAT_SIDE_MAX_WIDTH);
  const bottomHeight = clamp(panelSizes.codeChatBottom ?? 320, CODE_CHAT_BOTTOM_MIN_HEIGHT, CODE_CHAT_BOTTOM_MAX_HEIGHT);

  useEffect(() => {
    onActiveTargetChange?.(selection?.name ?? null);
  }, [onActiveTargetChange, selection?.name]);

  useEffect(() => {
    const handleAddToChat = (e: Event) => {
      const customEvent = e as CustomEvent<{ text: string; uri: string }>;
      const { text, uri } = customEvent.detail;
      const fileName = uri.split('/').pop() ?? uiText('components.file.df562e');
      setInput((prev) => {
        const separator = prev ? '\n\n' : '';
        return `${prev}${separator}\`\`\`${fileName}\n${text}\n\`\`\`\n`;
      });
    };
    window.addEventListener('lilka:ai:add-to-chat', handleAddToChat);
    return () => window.removeEventListener('lilka:ai:add-to-chat', handleAddToChat);
  }, []);

  useEffect(() => {
    if (!composeRequest) return;
    if (composeRequest.attachmentPath) {
      const path = composeRequest.attachmentPath;
      const name = path.split('/').pop() ?? uiText('components.file.df562e');
      updateComposerAttachments((prev) => (prev.some((attachment) => attachment.path === path) ? prev : [...prev, toComposerAttachment(name, path)]));
    }
    const prompt = composeRequest.prompt;
    if (prompt) {
      setInput((prev) => (prev ? `${prev}\n\n${prompt}` : prompt));
    }
    onComposeHandled?.();
  }, [composeRequest, onComposeHandled, updateComposerAttachments]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      const start = resizeStartRef.current;
      if (!start) return;
      if (dock === 'bottom') {
        setPanelSize('codeChatBottom', clamp(start.size - (event.clientY - start.y), CODE_CHAT_BOTTOM_MIN_HEIGHT, CODE_CHAT_BOTTOM_MAX_HEIGHT));
        return;
      }
      const delta = dock === 'left' ? event.clientX - start.x : start.x - event.clientX;
      setPanelSize('codeChatSide', clamp(start.size + delta, CODE_CHAT_SIDE_MIN_WIDTH, CODE_CHAT_SIDE_MAX_WIDTH));
    };
    const onUp = () => {
      resizeStartRef.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [dock, resizing, setPanelSize]);

  const startResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      resizeStartRef.current = { x: event.clientX, y: event.clientY, size: dock === 'bottom' ? bottomHeight : sideWidth };
      setResizing(true);
      document.body.style.cursor = dock === 'bottom' ? 'row-resize' : 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [bottomHeight, dock, sideWidth],
  );

  const updateResizeSize = useCallback(
    (nextSize: number) => {
      setPanelSize(
        dock === 'bottom' ? 'codeChatBottom' : 'codeChatSide',
        clamp(
          nextSize,
          dock === 'bottom' ? CODE_CHAT_BOTTOM_MIN_HEIGHT : CODE_CHAT_SIDE_MIN_WIDTH,
          dock === 'bottom' ? CODE_CHAT_BOTTOM_MAX_HEIGHT : CODE_CHAT_SIDE_MAX_WIDTH,
        ),
      );
    },
    [dock, setPanelSize],
  );

  const handleResizeKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const currentSize = dock === 'bottom' ? bottomHeight : sideWidth;
      const step = event.shiftKey ? 40 : 20;
      const min = dock === 'bottom' ? CODE_CHAT_BOTTOM_MIN_HEIGHT : CODE_CHAT_SIDE_MIN_WIDTH;
      const max = dock === 'bottom' ? CODE_CHAT_BOTTOM_MAX_HEIGHT : CODE_CHAT_SIDE_MAX_WIDTH;
      const growKey = dock === 'right' ? 'ArrowLeft' : 'ArrowRight';
      const shrinkKey = dock === 'right' ? 'ArrowRight' : 'ArrowLeft';

      if (event.key === 'Home') {
        event.preventDefault();
        updateResizeSize(min);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        updateResizeSize(max);
        return;
      }
      if (dock === 'bottom' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        updateResizeSize(currentSize + (event.key === 'ArrowUp' ? step : -step));
        return;
      }
      if (dock !== 'bottom' && (event.key === growKey || event.key === shrinkKey)) {
        event.preventDefault();
        updateResizeSize(currentSize + (event.key === growKey ? step : -step));
      }
    },
    [bottomHeight, dock, sideWidth, updateResizeSize],
  );

  const handleDrop = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      event.preventDefault();
      setDragActive(false);
      const dropped = getFileContextDropResult(event.dataTransfer).attachments;
      if (dropped.length === 0) return;
      updateComposerAttachments((prev) => {
        const paths = new Set(prev.map((attachment) => attachment.path));
        const next = dropped.filter((attachment) => !paths.has(attachment.path)).map((attachment) => toComposerAttachment(attachment.name, attachment.path));
        return next.length > 0 ? [...prev, ...next] : prev;
      });
    },
    [updateComposerAttachments],
  );

  const handleDragOver = useCallback((event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragActive(true);
  }, []);

  const handleDragLeave = useCallback((event: ReactDragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragActive(false);
  }, []);

  const resizeValueText =
    dock === 'bottom' ? uiText('code.pixels.high.54348b', { value0: bottomHeight }) : uiText('code.pixels.wide.cf25c7', { value0: sideWidth });

  return (
    <aside
      id="code-chat-panel"
      className="lk-code-chat-panel"
      style={{
        ...asideStyle,
        width: dock === 'bottom' ? '100%' : sideWidth,
        height: dock === 'bottom' ? bottomHeight : undefined,
        maxWidth: dock === 'bottom' ? '100%' : 'min(100%, 680px)',
        maxHeight: dock === 'bottom' ? 'min(65vh, 520px)' : undefined,
        borderLeft: dock === 'right' ? '1px solid var(--lk-border)' : 0,
        borderRight: dock === 'left' ? '1px solid var(--lk-border)' : 0,
        borderTop: dock === 'bottom' ? '1px solid var(--lk-border)' : 0,
        outline: dragActive ? '2px solid var(--lk-accent)' : undefined,
        outlineOffset: dragActive ? -2 : undefined,
      }}
      aria-label={uiText('components.assistant.chat.5ceff5')}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      {resizable && (
        /* biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role. */
        <div
          role="separator"
          tabIndex={0}
          aria-label={uiText('components.resize.chat.32da23')}
          aria-orientation={dock === 'bottom' ? 'horizontal' : 'vertical'}
          aria-valuemin={dock === 'bottom' ? CODE_CHAT_BOTTOM_MIN_HEIGHT : CODE_CHAT_SIDE_MIN_WIDTH}
          aria-valuemax={dock === 'bottom' ? CODE_CHAT_BOTTOM_MAX_HEIGHT : CODE_CHAT_SIDE_MAX_WIDTH}
          aria-valuenow={dock === 'bottom' ? bottomHeight : sideWidth}
          aria-valuetext={resizeValueText}
          title={uiText('code.drag.to.resize.c0e589')}
          onPointerDown={startResize}
          onKeyDown={handleResizeKeyDown}
          style={{
            position: 'absolute',
            top: dock === 'bottom' ? -4 : 0,
            left: dock === 'right' ? -4 : 0,
            right: dock === 'left' ? -4 : dock === 'bottom' ? 0 : undefined,
            bottom: dock === 'bottom' ? undefined : 0,
            width: dock === 'bottom' ? undefined : 10,
            height: dock === 'bottom' ? 10 : undefined,
            margin: 0,
            padding: 0,
            border: 0,
            background: resizing
              ? dock === 'bottom'
                ? 'linear-gradient(to bottom, transparent 4px, var(--lk-accent) 4px, var(--lk-accent) 6px, transparent 6px)'
                : 'linear-gradient(to right, transparent 4px, var(--lk-accent) 4px, var(--lk-accent) 6px, transparent 6px)'
              : dock === 'bottom'
                ? 'linear-gradient(to bottom, transparent 4px, color-mix(in srgb, var(--lk-border-strong) 55%, transparent) 4px, color-mix(in srgb, var(--lk-border-strong) 55%, transparent) 5px, transparent 5px)'
                : 'linear-gradient(to right, transparent 4px, color-mix(in srgb, var(--lk-border-strong) 55%, transparent) 4px, color-mix(in srgb, var(--lk-border-strong) 55%, transparent) 5px, transparent 5px)',
            cursor: dock === 'bottom' ? 'row-resize' : 'col-resize',
            zIndex: 3,
          }}
        />
      )}
      {(onBack || onToggleList) && (
        <div style={{ display: 'flex', alignItems: 'center', minHeight: 42, padding: '6px 8px', borderBottom: '1px solid var(--lk-border)', flexShrink: 0 }}>
          {onToggleList && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onToggleList}
              iconOnly
              aria-label={listCollapsed ? uiText('components.show.conversation.list.ef815c') : uiText('components.collapse.conversation.list.7e0a9a')}
              title={listCollapsed ? uiText('components.show.list.3f0eeb') : uiText('components.collapse.list.933771')}
              style={{ marginLeft: 0 }}
            >
              <Icon name={listCollapsed ? 'PanelLeftOpen' : 'PanelLeftClose'} size="sm" />
            </Button>
          )}
          {onBack && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onBack}
              iconOnly
              aria-label={uiText('code.close.conversation.380ae5')}
              title={uiText('code.close.conversation.380ae5')}
              style={{ marginLeft: 'auto' }}
            >
              <Icon name="X" size="sm" />
            </Button>
          )}
        </div>
      )}
      {selection && activeConversationId ? (
        <ActiveAgentChat
          key={activeConversationId}
          conversationId={activeConversationId}
          agentId={selection.id}
          agentName={selection.name}
          context={workspaceContext}
          fileCandidates={promptFileCandidates}
          value={input}
          onValueChange={setInput}
          attachments={composerAttachments}
          onAttachmentsChange={setComposerAttachments}
          onStreamingChange={handleStreamingChange}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onAgentChange={handleAgentChange}
          acpProvider={acpProvider}
          acpAgentId={selectedAgent?.id ?? null}
          projectScope={projectScope}
        />
      ) : (
        <>
          <div style={centeredHintStyle}>
            {resolveError ? (
              <p role="alert" style={{ maxWidth: 280, fontSize: 12, color: 'var(--lk-err)', textAlign: 'center', lineHeight: 1.5 }}>
                {resolveError}
              </p>
            ) : isResolving ? (
              <p style={{ maxWidth: 280, fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center', lineHeight: 1.5 }}>
                {uiText('code.preparing.conversation.28c7f7')}
              </p>
            ) : (
              <img src={lilkaLogo} alt="Lilka" style={{ width: 72, height: 72, borderRadius: 16, boxShadow: 'var(--lk-sh-2)', opacity: 0.9 }} />
            )}
          </div>
          <ChatComposer
            value={input}
            onValueChange={setInput}
            attachments={composerAttachments}
            onAttachmentsChange={setComposerAttachments}
            onSend={() => {}}
            placeholder={isResolving ? uiText('code.preparing.conversation.28c7f7') : undefined}
            agents={agents}
            selectedAgentId={selectedAgentId}
            onAgentChange={handleAgentChange}
            onCreateAgent={() => setNewAgentOpen(true)}
            onImportAgent={projectScope ? () => setImportAgentOpen(true) : undefined}
            acpProvider={acpProvider}
            acpAgentId={selectedAgent?.id ?? null}
            acpDiscovery={draftAcpWarm.discovery}
            acpWarmStatus={draftAcpWarm.status}
            acpWarmSessionId={draftAcpWarm.warmSessionId}
            acpConversationId={draftConversationId}
            onAcpRefresh={draftAcpWarm.refresh}
            onAcpDiscoveryUpdate={draftAcpWarm.patchDiscovery}
          />
        </>
      )}
      {newAgentOpen && (
        <NewAgentDialog
          scopeProjectId={projectScope?.projectId}
          onClose={() => setNewAgentOpen(false)}
          onCreated={(agentId) => {
            setSelectedAgentId(agentId);
            setNewAgentOpen(false);
            void utils.agentRouter.queryAgents.invalidate();
          }}
        />
      )}
      {importAgentOpen && projectScope && (
        <WorkshopImportDialog
          resourceType="agents"
          projectId={projectScope.projectId}
          onImported={(agentId) => {
            setSelectedAgentId(agentId);
            setImportAgentOpen(false);
            void utils.agentRouter.queryAgents.invalidate();
          }}
          onClose={() => setImportAgentOpen(false)}
        />
      )}
    </aside>
  );
}

interface ActiveAgentChatProps {
  conversationId: string;
  agentId: string;
  agentName: string;
  context?: WorkspaceContextInput;
  fileCandidates: PromptFileCandidate[];
  value: string;
  onValueChange: (value: string) => void;
  attachments: ChatComposerAttachment[];
  onAttachmentsChange: (attachments: ChatComposerAttachment[]) => void;
  onStreamingChange: (isStreaming: boolean) => void;
  agents: Array<{ id: string; name: string; description?: string | null }>;
  selectedAgentId: string | null;
  onAgentChange: (agentId: string) => void;
  acpProvider: { id: string; name: string; command: string } | null;
  acpAgentId: string | null;
  projectScope: ProjectScope | null;
}

/**
 * ActiveAgentChat — mounted once a persisted conversation id has been
 * resolved for the current target, mirroring `ChatPage`'s `ActiveChatPane`
 * so the dock reuses the exact same streaming/history stack instead of the
 * previous ephemeral `useAgencyChat` loop (04.2-T1/T2).
 */
function ActiveAgentChat({
  conversationId,
  agentId,
  agentName,
  context,
  fileCandidates,
  value,
  onValueChange,
  attachments,
  onAttachmentsChange,
  onStreamingChange,
  agents,
  selectedAgentId,
  onAgentChange,
  acpProvider,
  acpAgentId,
  projectScope,
}: ActiveAgentChatProps) {
  const acpWarm = useAcpWarmSession({
    projectId: projectScope?.projectId ?? null,
    conversationId,
    agentId: acpAgentId,
    workspaceCwd: context?.currentPath,
    enabled: Boolean(acpProvider && acpAgentId && projectScope?.projectId),
  });
  const {
    messages,
    streaming,
    isGenerating,
    send,
    resend,
    queue,
    steer,
    queuedMessages,
    updateQueuedMessage,
    removeQueuedMessage,
    error,
    isLoading,
    cancel,
    respondToAcpUserPrompt,
    availableAcpCommands,
  } = useConversationStream({ conversationId, agentId, context, warmSessionId: acpWarm.warmSessionId });

  useEffect(() => {
    onStreamingChange(streaming !== null);
  }, [streaming, onStreamingChange]);
  useEffect(() => () => onStreamingChange(false), [onStreamingChange]);

  const conversationForList = useMemo(
    () =>
      ({
        id: conversationId,
        title: agentName,
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId: agentId,
        targetName: agentName,
        pinned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        messages,
      }) as unknown as ConversationResponse,
    [conversationId, agentId, agentName, messages],
  );

  const handleSend = useCallback(
    async (text: string, nextAttachments: ChatComposerAttachment[], command?: CommandInvocation) => {
      const uploaded = await uploadAttachments(nextAttachments);
      await send(text, uploaded.length > 0 ? uploaded : undefined, command);
    },
    [send],
  );

  const handleQueue = useCallback(
    async (text: string, nextAttachments: ChatComposerAttachment[], command?: CommandInvocation) => {
      const uploaded = await uploadAttachments(nextAttachments);
      await queue(text, uploaded.length > 0 ? uploaded : undefined, command);
    },
    [queue],
  );

  return (
    <>
      <GoalBar conversationId={conversationId} isGenerating={isGenerating} />
      <MessagesList conversation={conversationForList} streaming={streaming} onRespondToAcpUserPrompt={respondToAcpUserPrompt} />

      {error && (
        <div className="px-3 py-1.5 text-[11px] text-err text-center" role="alert">
          <span>{error.message}</span>
          {resend && (
            <button type="button" className="ml-2 underline font-semibold" onClick={() => void resend()}>
              {uiText('components.resend.7ab7bf')}
            </button>
          )}
        </div>
      )}

      {isGenerating && (
        <div role="status" style={streamingRowStyle}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '2px 8px',
              borderRadius: 999,
              background: 'var(--lk-run-soft)',
              color: 'var(--lk-run)',
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: 999, background: 'var(--lk-run)', animation: 'lk-pulse 1s ease-in-out infinite' }} />
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {agentName} {uiText('components.running.bb3647')}
            </span>
          </span>
        </div>
      )}

      <ChatComposer
        value={value}
        onValueChange={onValueChange}
        attachments={attachments}
        onAttachmentsChange={onAttachmentsChange}
        onSend={handleSend}
        onQueue={handleQueue}
        goalEnabled={Boolean(projectScope?.projectId)}
        queuedMessages={queuedMessages}
        onUpdateQueuedMessage={updateQueuedMessage}
        onRemoveQueuedMessage={removeQueuedMessage}
        onSteerQueuedMessage={steer}
        onStop={cancel}
        generating={isGenerating}
        disabled={isLoading}
        placeholder={uiText('components.describe.the.task.press.enter.to.send.3d986a')}
        fileCandidates={fileCandidates}
        agents={agents}
        selectedAgentId={selectedAgentId}
        onAgentChange={onAgentChange}
        acpProvider={acpProvider}
        acpAgentId={acpAgentId}
        acpDiscovery={
          acpWarm.discovery
            ? { ...acpWarm.discovery, availableCommands: availableAcpCommands.length ? availableAcpCommands : acpWarm.discovery.availableCommands }
            : null
        }
        acpWarmStatus={isGenerating ? 'busy' : acpWarm.status}
        acpWarmSessionId={acpWarm.warmSessionId}
        acpConversationId={conversationId}
        onAcpRefresh={acpWarm.refresh}
        onAcpDiscoveryUpdate={acpWarm.patchDiscovery}
      />
    </>
  );
}
