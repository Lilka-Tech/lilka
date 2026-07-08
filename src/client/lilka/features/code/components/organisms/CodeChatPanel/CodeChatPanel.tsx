import { useAgencyChat } from '@client/lilka/features/code/hooks/useAgencyChat';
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
import { deriveAvatar, deriveColor } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg, type AgentMsgPart, type AgentMsgToolCall, toAgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { PromptAssistPanel, usePromptAssist } from '@/client/lilka/components/molecules/PromptAssist';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { WorkLauncherMenu } from '@/client/lilka/components/molecules/WorkLauncherMenu';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import type { ProjectScope } from '@/client/lilka/features/projects/types';
import { AgencyTaskWorkspace } from '@/client/lilka/features/task-workflow/components/AgencyTaskWorkspace';
import { getFileContextDropResult, useAttachments } from '@/client/lilka/hooks/useAttachments';
import type { MessagePart, ToolCallState } from '@/client/lilka/types';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const CODE_CHAT_SIDE_MIN_WIDTH = 320;
const CODE_CHAT_SIDE_MAX_WIDTH = 680;
const CODE_CHAT_BOTTOM_MIN_HEIGHT = 220;
const CODE_CHAT_BOTTOM_MAX_HEIGHT = 520;

function responseText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toCodeAgentMsgToolCall(toolCall: ToolCallState): AgentMsgToolCall {
  const normalized = toAgentMsgToolCall(toolCall);
  return {
    ...normalized,
    status: toolCall.status === 'calling' ? 'running' : 'done',
  };
}

function toCodeAgentMsgParts(parts: MessagePart[] | undefined): AgentMsgPart[] | undefined {
  const mapped = parts
    ?.flatMap((part): AgentMsgPart[] => {
      if (part.type === 'text') return part.text.trim().length > 0 ? [{ type: 'text', text: part.text }] : [];
      if (part.type === 'reasoning') return part.text.trim().length > 0 ? [{ type: 'reasoning', text: part.text, isActive: part.isActive }] : [];
      if (part.type === 'tool-call') return [{ type: 'tool-call', toolCall: toCodeAgentMsgToolCall(part.toolCall) }];
      return [];
    })
    .filter(Boolean);
  return mapped && mapped.length > 0 ? mapped : undefined;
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

const messagesStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minHeight: 0,
  minWidth: 0,
};

const composerShellStyle: CSSProperties = {
  padding: 10,
  borderTop: '1px solid var(--lk-border)',
  flexShrink: 0,
  minWidth: 0,
};

const composerBoxStyle: CSSProperties = {
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 8,
  minWidth: 0,
};

const touchIconButtonStyle: CSSProperties = {
  width: 44,
  minWidth: 44,
  height: 44,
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
 * CodeChatPanel — right-hand 400px chat column. Reuses the v0
 * `useAgencyChat` hook (streaming, task creation, step orchestration) but
 * renders messages with the `UserMsg` / `AgentMsg` molecules. Includes
 * the Spec-Driven flow visualiser and a composer with @file chips.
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
  const { messages, isStreaming, selection, setSelection, sendMessage, clearMessages, stopGeneration } = useAgencyChat({
    context: workspaceContext,
    projectId: projectScope?.projectId,
  });
  const allowedAgentIds = useMemo(() => (projectScope?.linkedAgents.length ? projectScope.linkedAgents.map((agent) => agent.id) : undefined), [projectScope]);
  const allowedAgencyIds = useMemo(
    () => (projectScope?.linkedAgencies.length ? projectScope.linkedAgencies.map((agency) => agency.id) : undefined),
    [projectScope],
  );
  const { panelSizes, setPanelSize } = useWorkspaceChrome();
  const { attachments, attachmentFeedback, addAttachment, addAttachments, removeAttachment, clearAttachments, serializeAttachments } = useAttachments();
  const [input, setInput] = useState('');
  const [assistIndex, setAssistIndex] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [resizing, setResizing] = useState(false);
  const resizeStartRef = useRef<{ x: number; y: number; size: number } | null>(null);

  const assist = usePromptAssist({ value: input });
  const assistOpen = assist.isOpen && assistIndex < assist.options.length;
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
      const name = composeRequest.attachmentPath.split('/').pop() ?? 'arquivo';
      addAttachment(name, composeRequest.attachmentPath);
    }
    const prompt = composeRequest.prompt;
    if (prompt) {
      setInput((prev) => (prev ? `${prev}\n\n${prompt}` : prompt));
    }
    onComposeHandled?.();
  }, [addAttachment, composeRequest, onComposeHandled]);

  const startChat = useCallback(
    (agent: AgentResponse) => {
      const name = responseText(agent.name);
      setSelection({ type: 'agent', id: responseText(agent.id), name });
      onActiveTargetChange?.(name);
      clearMessages();
      setInput('');
      clearAttachments();
    },
    [clearAttachments, clearMessages, onActiveTargetChange, setSelection],
  );

  const startTask = useCallback(
    (agency: AgencyResponse) => {
      const name = responseText(agency.name);
      setSelection({ type: 'agency', id: responseText(agency.id), name });
      onActiveTargetChange?.(name);
      clearMessages();
      setInput('');
      clearAttachments();
    },
    [clearAttachments, clearMessages, onActiveTargetChange, setSelection],
  );

  const handleSend = useCallback(() => {
    const trimmed = input.trim();
    const prompt = serializeAttachments(trimmed).trim();
    if (!prompt || !selection) return;
    if (selection.type === 'agency') return;
    void sendMessage(prompt);
    setInput('');
    clearAttachments();
  }, [clearAttachments, input, selection, sendMessage, serializeAttachments]);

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

  const selectAssistOption = useCallback(
    (option: (typeof assist.options)[number]) => {
      setInput(assist.apply(option));
    },
    [assist],
  );

  const handleStop = useCallback(() => {
    stopGeneration();
  }, [stopGeneration]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (assistOpen) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setAssistIndex((value) => (value + 1) % assist.options.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setAssistIndex((value) => (value - 1 + assist.options.length) % assist.options.length);
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const selected = assist.options[Math.min(assistIndex, assist.options.length - 1)];
          if (selected) selectAssistOption(selected);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setAssistIndex(assist.options.length);
          return;
        }
      }
      const isSendShortcut = e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey);
      if (isSendShortcut) {
        e.preventDefault();
        handleSend();
      }
    },
    [assist.options, assistOpen, assistIndex, handleSend, selectAssistOption],
  );

  const handleDrop = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      event.preventDefault();
      setDragActive(false);
      addAttachments(getFileContextDropResult(event.dataTransfer));
    },
    [addAttachments],
  );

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
  const composerPlaceholder = !hasSelection
    ? projectScope
      ? 'Escolha um agente ou agência do projeto no menu +.'
      : 'Escolha um agente para começar.'
    : isAgencySelection
      ? 'O fluxo da agência aparece acima.'
      : 'Descreva a tarefa para o agente. Cmd+Enter envia.';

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
        <TargetSummary
          selection={selection}
          projectScope={projectScope}
          linkedAgentCount={allowedAgentIds?.length ?? 0}
          linkedAgencyCount={allowedAgencyIds?.length ?? 0}
        />
        <div style={{ flex: 1, minWidth: 0 }} />
        <WorkLauncherMenu
          onStartChat={startChat}
          onStartTask={startTask}
          disabled={isStreaming}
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
      ) : (
        <>
          <div style={messagesStyle}>
            {messages.length === 0 && !isStreaming && hasSelection && (
              <div style={{ margin: 'auto', maxWidth: 280, fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center', lineHeight: 1.5 }}>
                Envie uma mensagem para <span style={{ color: 'var(--lk-fg-2)', fontWeight: 600, overflowWrap: 'anywhere' }}>{selection?.name}</span> ou arraste
                arquivos do projeto aqui para adicionar contexto.
              </div>
            )}
            {messages.length === 0 && !isStreaming && !hasSelection && projectScope && (
              <div style={{ margin: 'auto', maxWidth: 300, fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center', lineHeight: 1.55 }}>
                Use o botão <span style={{ color: 'var(--lk-fg-2)', fontWeight: 600 }}>+</span> acima para escolher um agente ou agência vinculada a este
                projeto. Somente o harness do projeto aparece aqui — agentes globais ficam fora do Cowork.
              </div>
            )}

            {messages.map((msg, i) => {
              const key = `${msg.role}-${msg.timestamp?.getTime() ?? i}-${i}`;
              if (msg.role === 'user') {
                return <UserMsg key={key} text={msg.content} />;
              }

              const agentName = msg.agentName ?? selection?.name ?? 'Assistant';
              const agentId = selection?.id ?? agentName;
              const parts = toCodeAgentMsgParts(msg.parts);
              return (
                <AgentMsg
                  key={key}
                  agentName={agentName}
                  agentColor={msg.isError ? 'var(--lk-err)' : deriveColor(agentId, 'agent')}
                  agentAvatar={msg.isError ? '⚠' : deriveAvatar(agentId, 'agent')}
                  body={msg.content || (msg.isError ? 'Não conseguimos concluir a resposta. Tente enviar a mensagem novamente.' : 'Pensando...')}
                  tools={msg.toolCalls?.map(toCodeAgentMsgToolCall)}
                  parts={parts}
                />
              );
            })}

            {isStreaming && (
              <div
                role="status"
                style={{
                  display: 'flex',
                  gap: 6,
                  padding: 8,
                  background: 'var(--lk-bg-2)',
                  borderRadius: 8,
                  border: '1px solid var(--lk-border)',
                  alignItems: 'center',
                  minWidth: 0,
                }}
              >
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
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 999,
                      background: 'var(--lk-run)',
                      animation: 'lk-pulse 1s ease-in-out infinite',
                    }}
                  />
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {selection?.name ? `${selection.name} em execução` : 'Em execução'}
                  </span>
                </span>
                <div style={{ flex: 1, minWidth: 0 }} />
                <button
                  type="button"
                  onClick={handleStop}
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
          </div>

          <div style={{ ...composerShellStyle, position: 'relative' }}>
            {assistOpen && <PromptAssistPanel options={assist.options} activeIndex={assistIndex} onSelect={selectAssistOption} />}
            <div style={composerBoxStyle}>
              {attachments.length > 0 && (
                <div style={{ display: 'flex', gap: 4, marginBottom: 6, flexWrap: 'wrap' }}>
                  {attachments.map((attachment) => (
                    <FileAttachmentChip
                      key={attachment.id}
                      name={attachment.name}
                      extension={attachment.extension}
                      onRemove={() => removeAttachment(attachment.id)}
                    />
                  ))}
                </div>
              )}
              {attachmentFeedback && (
                <div style={{ color: 'var(--lk-warn)', fontSize: 12, marginBottom: 6 }} role="status">
                  {attachmentFeedback}
                </div>
              )}

              <textarea
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setAssistIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={composerPlaceholder}
                disabled={!hasSelection || isStreaming || isAgencySelection}
                rows={2}
                style={{
                  width: '100%',
                  border: 0,
                  background: 'transparent',
                  outline: 'none',
                  resize: 'none',
                  fontSize: 12.5,
                  padding: '2px 0',
                  color: 'var(--lk-fg)',
                  fontFamily: 'var(--lk-ff)',
                  lineHeight: 1.5,
                  minHeight: 44,
                }}
              />

              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4, minWidth: 0 }}>
                <div style={{ flex: 1 }} />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="lk-btn lk-ghost lk-sm lk-icon"
                    aria-label="Parar geração"
                    title="Parar geração"
                    style={{ ...touchIconButtonStyle, color: 'var(--lk-err)' }}
                  >
                    <Icon name="Stop" size="sm" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={(!input.trim() && attachments.length === 0) || !hasSelection}
                    className="lk-btn lk-primary lk-sm lk-icon"
                    aria-label="Enviar mensagem"
                    title="Enviar mensagem (⌘↵)"
                    style={touchIconButtonStyle}
                  >
                    <Icon name="Send" size="sm" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}

function TargetSummary({
  selection,
  projectScope = null,
  linkedAgentCount = 0,
  linkedAgencyCount = 0,
}: {
  selection: ReturnType<typeof useAgencyChat>['selection'];
  projectScope?: ProjectScope | null;
  linkedAgentCount?: number;
  linkedAgencyCount?: number;
}) {
  if (!selection) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <Icon name="Chat" size="sm" />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Nenhum agente selecionado</span>
        </div>
        {projectScope && (
          <span style={{ fontSize: 10.5, lineHeight: 1.4, paddingLeft: 22 }}>
            Cowork usa o harness de <span style={{ color: 'var(--lk-fg-2)' }}>{projectScope.project.name}</span>
            {linkedAgentCount + linkedAgencyCount > 0
              ? ` (${linkedAgentCount} agente${linkedAgentCount === 1 ? '' : 's'}, ${linkedAgencyCount} agência${linkedAgencyCount === 1 ? '' : 's'})`
              : ' — vincule agentes em Configurações → Harness'}
            .
          </span>
        )}
      </div>
    );
  }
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
