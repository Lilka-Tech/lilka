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
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import type { PromptFileCandidate } from '@/client/lilka/components/molecules/PromptAssist';
import { WorkLauncherMenu } from '@/client/lilka/components/molecules/WorkLauncherMenu';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChatComposer, type ChatComposerAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList';
import { uploadAttachments } from '@/client/lilka/features/chat/uploadAttachments';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { useCodeChatTarget } from '@/client/lilka/features/code/hooks/useCodeChatTarget';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { AgencyTaskWorkspace } from '@/client/lilka/features/task-workflow/components/AgencyTaskWorkspace';
import { useRootPromptFileCandidates } from '@/client/lilka/features/workspace-files';
import { getFileContextDropResult } from '@/client/lilka/hooks/useAttachments';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { EntitySelection } from '../../../types';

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

const headerStyle: CSSProperties = {
  padding: 10,
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
  flexShrink: 0,
  overflow: 'hidden',
};

const touchIconButtonStyle: CSSProperties = {
  width: 44,
  minWidth: 44,
  height: 44,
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
  onClose?: () => void;
  dock?: 'left' | 'right' | 'bottom';
  projectScope?: ProjectScope | null;
  harnessConversationId?: string | null;
  /** Pre-fills the composer / attaches a file, triggered by document viewers. */
  composeRequest?: CodeComposeRequest | null;
  onComposeHandled?: () => void;
}

/**
 * CodeChatPanel — right-hand dockable chat column. Agent conversations are
 * persisted rows shared with the main Chat (`useConversationStream` +
 * `MessagesList`, 04.2-T1/T2): picking an agent via `WorkLauncherMenu`
 * resolves (creates or reuses) a normal `AGENT`-kind conversation for the
 * current project scope, so it also appears in `ChatPage`/`ChatSidebar`'s
 * history. Agency selections keep rendering `AgencyTaskWorkspace`, which
 * already owns its own task-based history independently of this migration.
 */
export function CodeChatPanel({
  onActiveTargetChange,
  onClose,
  dock = 'right',
  projectScope = null,
  harnessConversationId = null,
  composeRequest = null,
  onComposeHandled,
}: CodeChatPanelProps) {
  const { projectRoot } = useProject();
  const workspaceContext = useMemo(() => (projectRoot ? { currentPath: projectRoot } : undefined), [projectRoot]);
  const { selection, activeConversationId, isResolving, resolveError, startChat, startTask } = useCodeChatTarget(projectScope);
  const allowedAgentIds = useMemo(() => (projectScope?.linkedAgents.length ? projectScope.linkedAgents.map((agent) => agent.id) : undefined), [projectScope]);
  const allowedAgencyIds = useMemo(
    () => (projectScope?.linkedAgencies.length ? projectScope.linkedAgencies.map((agency) => agency.id) : undefined),
    [projectScope],
  );
  const promptFileCandidates = useRootPromptFileCandidates('code', {
    includeGitIgnoredFilter: false,
    projectRoot: projectRoot || undefined,
    projectRootRequired: !!projectScope,
  });
  const { panelSizes, setPanelSize } = useWorkspaceChrome();
  const [input, setInput] = useState('');
  const [composerAttachments, setComposerAttachments] = useState<ChatComposerAttachment[]>([]);
  const [isChatStreaming, setIsChatStreaming] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [resizing, setResizing] = useState(false);
  const resizeStartRef = useRef<{ x: number; y: number; size: number } | null>(null);

  const sideWidth = clamp(panelSizes.codeChatSide ?? 400, CODE_CHAT_SIDE_MIN_WIDTH, CODE_CHAT_SIDE_MAX_WIDTH);
  const bottomHeight = clamp(panelSizes.codeChatBottom ?? 320, CODE_CHAT_BOTTOM_MIN_HEIGHT, CODE_CHAT_BOTTOM_MAX_HEIGHT);

  useEffect(() => {
    onActiveTargetChange?.(selection?.name ?? null);
  }, [onActiveTargetChange, selection?.name]);

  useEffect(() => {
    const handleAddToChat = (e: Event) => {
      const customEvent = e as CustomEvent<{ text: string; uri: string }>;
      const { text, uri } = customEvent.detail;
      const fileName = uri.split('/').pop() ?? 'arquivo';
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
      const name = path.split('/').pop() ?? 'arquivo';
      setComposerAttachments((prev) => (prev.some((attachment) => attachment.path === path) ? prev : [...prev, toComposerAttachment(name, path)]));
    }
    const prompt = composeRequest.prompt;
    if (prompt) {
      setInput((prev) => (prev ? `${prev}\n\n${prompt}` : prompt));
    }
    onComposeHandled?.();
  }, [composeRequest, onComposeHandled]);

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

  const handleDrop = useCallback((event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragActive(false);
    const dropped = getFileContextDropResult(event.dataTransfer).attachments;
    if (dropped.length === 0) return;
    setComposerAttachments((prev) => {
      const paths = new Set(prev.map((attachment) => attachment.path));
      const next = dropped.filter((attachment) => !paths.has(attachment.path)).map((attachment) => toComposerAttachment(attachment.name, attachment.path));
      return next.length > 0 ? [...prev, ...next] : prev;
    });
  }, []);

  const handleDragOver = useCallback((event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragActive(true);
  }, []);

  const handleDragLeave = useCallback((event: ReactDragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragActive(false);
  }, []);

  const hasSelection = !!selection;
  const isAgencySelection = selection?.type === 'agency';
  const resizeValueText = dock === 'bottom' ? `${bottomHeight} pixels de altura` : `${sideWidth} pixels de largura`;
  const composerPlaceholder = isResolving
    ? 'Preparando conversa...'
    : hasSelection
      ? 'Descreva a tarefa. Enter envia.'
      : 'Escolha um agente ou agência no menu +.';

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
      aria-label="Chat de assistente"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role. */}
      <div
        role="separator"
        tabIndex={0}
        aria-label="Redimensionar chat"
        aria-orientation={dock === 'bottom' ? 'horizontal' : 'vertical'}
        aria-valuemin={dock === 'bottom' ? CODE_CHAT_BOTTOM_MIN_HEIGHT : CODE_CHAT_SIDE_MIN_WIDTH}
        aria-valuemax={dock === 'bottom' ? CODE_CHAT_BOTTOM_MAX_HEIGHT : CODE_CHAT_SIDE_MAX_WIDTH}
        aria-valuenow={dock === 'bottom' ? bottomHeight : sideWidth}
        aria-valuetext={resizeValueText}
        title="Arraste para redimensionar"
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
      {harnessConversationId && projectScope && (
        <InlineStatus compact role="note" style={{ margin: '8px 10px 0', flexShrink: 0 }}>
          Conversa do projeto selecionada. O histórico completo está na aba Chat; aqui as próximas mensagens continuam com memória do projeto.
        </InlineStatus>
      )}
      <div style={headerStyle}>
        <TargetSummary selection={selection} />
        <div style={{ flex: 1, minWidth: 0 }} />
        <WorkLauncherMenu
          onStartChat={startChat}
          onStartTask={startTask}
          disabled={isResolving || isChatStreaming}
          allowedAgentIds={allowedAgentIds}
          allowedAgencyIds={allowedAgencyIds}
        />
        {onClose && (
          <button
            type="button"
            className="lk-btn lk-ghost lk-sm lk-icon"
            title="Recolher chat"
            aria-label="Recolher chat"
            aria-controls="code-chat-panel"
            aria-expanded={true}
            onClick={onClose}
            style={touchIconButtonStyle}
          >
            <Icon name={dock === 'left' ? 'PanelLeftClose' : dock === 'bottom' ? 'PanelBottomClose' : 'PanelRightClose'} size="sm" />
          </button>
        )}
      </div>

      {isAgencySelection && selection ? (
        <AgencyTaskWorkspace agencyId={selection.id} />
      ) : selection && activeConversationId ? (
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
          onStreamingChange={setIsChatStreaming}
        />
      ) : (
        <>
          <div style={centeredHintStyle}>
            {resolveError ? (
              <p role="alert" style={{ maxWidth: 280, fontSize: 12, color: 'var(--lk-err)', textAlign: 'center', lineHeight: 1.5 }}>
                {resolveError}
              </p>
            ) : (
              <p style={{ maxWidth: 280, fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center', lineHeight: 1.5 }}>
                {isResolving
                  ? 'Preparando conversa...'
                  : 'Escolha um agente ou agência no menu + para começar, ou arraste arquivos do projeto aqui para adicionar contexto.'}
              </p>
            )}
          </div>
          <ChatComposer
            value={input}
            onValueChange={setInput}
            attachments={composerAttachments}
            onAttachmentsChange={setComposerAttachments}
            onSend={() => {}}
            disabled
            placeholder={composerPlaceholder}
          />
        </>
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
}: ActiveAgentChatProps) {
  const { messages, streaming, send, error, isLoading, cancel } = useConversationStream({ conversationId, agentId, context });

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
    async (text: string, nextAttachments: ChatComposerAttachment[]) => {
      const uploaded = await uploadAttachments(nextAttachments);
      await send(text, uploaded.length > 0 ? uploaded : undefined);
    },
    [send],
  );

  return (
    <>
      <MessagesList conversation={conversationForList} streaming={streaming} />

      {error && (
        <div className="px-3 py-1.5 text-[11px] text-err text-center" role="alert">
          {error.message}
        </div>
      )}

      {streaming && (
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
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{agentName} em execução</span>
          </span>
          <div style={{ flex: 1, minWidth: 0 }} />
          <button
            type="button"
            onClick={cancel}
            className="lk-btn lk-ghost lk-sm"
            aria-label="Parar geração"
            title="Parar geração"
            style={{ minHeight: 44, color: 'var(--lk-err)' }}
          >
            <Icon name="Stop" size="sm" />
            Parar
          </button>
        </div>
      )}

      <ChatComposer
        value={value}
        onValueChange={onValueChange}
        attachments={attachments}
        onAttachmentsChange={onAttachmentsChange}
        onSend={handleSend}
        disabled={isLoading || streaming !== null}
        placeholder="Descreva a tarefa. Enter envia."
        fileCandidates={fileCandidates}
      />
    </>
  );
}

function TargetSummary({ selection }: { selection: EntitySelection | null }) {
  if (!selection) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <EntityIdentityBadge kind={selection.type} name={selection.name} size="sm" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          title={selection.name}
          style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {selection.name}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selection.type === 'agency' ? 'Fluxo de tarefa' : 'Chat com agente'}
        </div>
      </div>
    </div>
  );
}
