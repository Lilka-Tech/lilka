import { useAgencyChat } from '@client/lilka/features/code/hooks/useAgencyChat';
import {
  type CSSProperties,
  type KeyboardEvent,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { deriveAvatar, deriveColor } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg } from '@/client/lilka/components/molecules/AgentMsg';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { PromptAssistPanel, usePromptAssist } from '@/client/lilka/components/molecules/PromptAssist';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { WorkLauncherMenu } from '@/client/lilka/components/molecules/WorkLauncherMenu';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { AgencyTaskWorkspace } from '@/client/lilka/features/task-workflow/components/AgencyTaskWorkspace';
import { getFileContextDropResult, useAttachments } from '@/client/lilka/hooks/useAttachments';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const CODE_CHAT_SIDE_MIN_WIDTH = 320;
const CODE_CHAT_SIDE_MAX_WIDTH = 680;
const CODE_CHAT_BOTTOM_MIN_HEIGHT = 220;
const CODE_CHAT_BOTTOM_MAX_HEIGHT = 520;

function responseText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const asideStyle: CSSProperties = {
  width: 400,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  position: 'relative',
};

const headerStyle: CSSProperties = {
  padding: 10,
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
};

const messagesStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const composerShellStyle: CSSProperties = {
  padding: 10,
  borderTop: '1px solid var(--lk-border)',
};

const composerBoxStyle: CSSProperties = {
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 8,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export interface CodeChatPanelProps {
  onActiveTargetChange?: (name: string | null) => void;
  onClose?: () => void;
  dock?: 'left' | 'right' | 'bottom';
}

/**
 * CodeChatPanel — right-hand 400px chat column. Reuses the v0
 * `useAgencyChat` hook (streaming, task creation, step orchestration) but
 * renders messages with the `UserMsg` / `AgentMsg` molecules. Includes
 * the Spec-Driven flow visualiser and a composer with @file chips.
 */
export function CodeChatPanel({ onActiveTargetChange, onClose, dock = 'right' }: CodeChatPanelProps) {
  const { messages, isStreaming, selection, setSelection, sendMessage, clearMessages, stopGeneration } = useAgencyChat();
  const { panelSizes, setPanelSize } = useWorkspaceChrome();
  const { attachments, attachmentFeedback, addAttachments, removeAttachment, clearAttachments, serializeAttachments } = useAttachments();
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
    (event: ReactPointerEvent<HTMLHRElement>) => {
      event.preventDefault();
      resizeStartRef.current = { x: event.clientX, y: event.clientY, size: dock === 'bottom' ? bottomHeight : sideWidth };
      setResizing(true);
      document.body.style.cursor = dock === 'bottom' ? 'row-resize' : 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [bottomHeight, dock, sideWidth],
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
  const composerPlaceholder = !hasSelection ? 'Escolha no seletor acima para começar.' : isAgencySelection ? '' : 'Diga ao agente o que fazer…  ⌘↵';

  return (
    <aside
      id="code-chat-panel"
      className="lk-code-chat-panel"
      style={{
        ...asideStyle,
        width: dock === 'bottom' ? '100%' : sideWidth,
        height: dock === 'bottom' ? bottomHeight : undefined,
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
      <hr
        tabIndex={0}
        aria-label="Redimensionar chat"
        aria-orientation={dock === 'bottom' ? 'horizontal' : 'vertical'}
        title="Arraste para redimensionar"
        onPointerDown={startResize}
        style={{
          position: 'absolute',
          top: dock === 'bottom' ? -4 : 0,
          left: dock === 'right' ? -4 : 0,
          right: dock === 'left' ? -4 : dock === 'bottom' ? 0 : undefined,
          bottom: dock === 'bottom' ? undefined : 0,
          width: dock === 'bottom' ? undefined : 8,
          height: dock === 'bottom' ? 8 : undefined,
          margin: 0,
          padding: 0,
          border: 0,
          background: resizing ? 'var(--lk-accent)' : 'color-mix(in srgb, var(--lk-border-strong) 55%, transparent)',
          cursor: dock === 'bottom' ? 'row-resize' : 'col-resize',
          zIndex: 3,
        }}
      />
      <div style={headerStyle}>
        <TargetSummary selection={selection} />
        <div style={{ flex: 1 }} />
        <WorkLauncherMenu onStartChat={startChat} onStartTask={startTask} disabled={isStreaming} />
        {onClose && (
          <button
            type="button"
            className="lk-btn lk-ghost lk-sm lk-icon"
            title="Recolher chat"
            aria-label="Recolher chat"
            aria-controls="code-chat-panel"
            aria-expanded={true}
            onClick={onClose}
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
              <div style={{ margin: 'auto', fontSize: 12, color: 'var(--lk-fg-3)', textAlign: 'center' }}>{`Converse com ${selection?.name}`}</div>
            )}

            {messages.map((msg, i) => {
              const key = `${msg.role}-${msg.timestamp?.getTime() ?? i}-${i}`;
              if (msg.role === 'user') {
                return <UserMsg key={key} text={msg.content} />;
              }

              const agentName = msg.agentName ?? selection?.name ?? 'Assistant';
              const agentId = selection?.id ?? agentName;
              return (
                <AgentMsg
                  key={key}
                  agentName={agentName}
                  agentColor={msg.isError ? 'var(--lk-err)' : deriveColor(agentId, 'agent')}
                  agentAvatar={msg.isError ? '⚠' : deriveAvatar(agentId, 'agent')}
                  body={msg.content || (msg.isError ? 'Erro no stream.' : '…')}
                  tools={msg.toolCalls?.map((tc) => ({
                    name: tc.toolName,
                    input: JSON.stringify(tc.args ?? {}),
                    out: tc.result ? String(tc.result).slice(0, 120) : undefined,
                  }))}
                />
              );
            })}

            {isStreaming && (
              <div
                style={{
                  display: 'flex',
                  gap: 6,
                  padding: 8,
                  background: 'var(--lk-bg-2)',
                  borderRadius: 8,
                  border: '1px solid var(--lk-border)',
                  alignItems: 'center',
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
                  {selection?.name ? `${selection.name} rodando` : 'Rodando'}
                </span>
                <div style={{ flex: 1 }} />
                <button
                  type="button"
                  onClick={handleStop}
                  className="lk-btn lk-ghost lk-sm"
                  aria-label="Parar geração"
                  title="Parar geração"
                  style={{ height: 22, color: 'var(--lk-err)' }}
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
                }}
              />

              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                <div style={{ flex: 1 }} />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="lk-btn lk-ghost lk-sm lk-icon"
                    aria-label="Parar geração"
                    title="Parar geração"
                    style={{ width: 28, height: 24, color: 'var(--lk-err)' }}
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
                    style={{ width: 28, height: 24 }}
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

function TargetSummary({ selection }: { selection: ReturnType<typeof useAgencyChat>['selection'] }) {
  if (!selection) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, color: 'var(--lk-fg-3)', fontSize: 12.5 }}>
        <Icon name="Chat" size="sm" />
        <span>Sem alvo selecionado</span>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <EntityIdentityBadge kind={selection.type} name={selection.name} size="sm" />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selection.name}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{selection.type === 'agency' ? 'Task workflow' : 'Chat com agente'}</div>
      </div>
    </div>
  );
}
