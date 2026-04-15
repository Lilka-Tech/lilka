import { ModalityBadges } from '@client/lilka/features/cowork/components/atoms/ModalityBadges/ModalityBadges';
import { useWorkspace } from '@client/lilka/features/cowork/components/pages/Workspace/WorkspaceContext';
import { useAgentChat } from '@client/lilka/features/cowork/hooks/useAgentChat';
import { useModels } from '@client/lilka/features/cowork/hooks/useModels';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { ChatMessage, TypingIndicator } from '@/client/lilka/components/molecules/ChatMessage';
import { SearchableSelect } from '@/client/lilka/components/molecules/SearchableSelect';
import { useAttachments } from '@/client/lilka/hooks/useAttachments';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import { trpc } from '@/client/lilka/service';
import './AgentHistorySidebar.css';

interface Agent {
  id: string;
  name: string;
  description: string;
}

const DEFAULT_AGENT_NAME = 'Assistente Geral';
const TURBO_AGENT_NAME = 'Turbo';

const FILESYSTEM_MUTATING_TOOLS = new Set([
  'file_delete',
  'file_move',
  'file_copy',
  'file_rename',
  'file_write',
  'file_create',
  'file_append',
  'file_replace_text',
  'dir_create',
]);

type ChatMode = 'assistant' | 'turbo';

export const AgentHistorySidebar: React.FC = () => {
  const [mode, setMode] = useState<ChatMode>('assistant');
  const [isDragOver, setIsDragOver] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const {
    setActivePanel,
    setSelectedAgencyId,
    setSelectedAgentId: setWorkspaceAgentId,
    selectedFilePath,
    sidebarInputRef,
  } = useWorkspace();

  const handleNavigate = useCallback(
    (target: { panel: string; agencyId?: string; agentId?: string }) => {
      setActivePanel(target.panel as Parameters<typeof setActivePanel>[0]);
      if (target.agencyId) setSelectedAgencyId(target.agencyId);
      if (target.agentId) setWorkspaceAgentId(target.agentId);
    },
    [setActivePanel, setSelectedAgencyId, setWorkspaceAgentId],
  );

  const utils = trpc.useUtils();
  const handleToolAction = useCallback(
    (result: any) => {
      if (result.entity === 'agency') utils.agencyRouter.queryAgencies.invalidate();
      if (result.entity === 'agent') utils.agentRouter.queryAgents.invalidate();
      if (result.entity === 'step') utils.stepRouter.queryStepsByAgency.invalidate();
      if (result.entity === 'command') utils.commandRouter.queryCommands.invalidate();
    },
    [utils],
  );

  const handleToolComplete = useCallback(
    (toolName: string) => {
      if (FILESYSTEM_MUTATING_TOOLS.has(toolName)) {
        utils.filesystemRouter.listDirectory.invalidate();
      }
    },
    [utils],
  );

  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const { models } = useModels();
  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => utils.agentRouter.queryAgents.invalidate(),
  });

  const modelOptions = useMemo(
    () =>
      models.map((m) => ({
        value: m.id,
        label: m.name,
        group: m.providerName,
      })),
    [models],
  );

  const { assistantId, turboId } = useMemo(() => {
    if (!agents?.length) return { assistantId: '', turboId: '' };
    const assistant = agents.find((a: Agent) => a.name === DEFAULT_AGENT_NAME);
    const turbo = agents.find((a: Agent) => a.name === TURBO_AGENT_NAME);
    return {
      assistantId: assistant?.id || '',
      turboId: turbo?.id || '',
    };
  }, [agents]);

  const activeAgentId = mode === 'turbo' && turboId ? turboId : assistantId;
  const activeAgent = agents?.find((a: any) => a.id === activeAgentId);
  const activeModelId = (activeAgent as any)?.model?.id;
  const activeInputModalities = (activeAgent as any)?.inputModalities ?? null;
  const activeOutputModalities = (activeAgent as any)?.outputModalities ?? null;

  const handleModelChange = useCallback(
    (modelId: string) => {
      if (!activeAgentId || !modelId) return;
      updateAgent.mutate({ id: activeAgentId, modelId });
    },
    [activeAgentId, updateAgent],
  );

  const chat = useAgentChat({
    agentId: activeAgentId,
    onToolAction: handleToolAction,
    onToolComplete: handleToolComplete,
    currentPath: selectedFilePath || '~',
  });

  useEffect(() => {
    sidebarInputRef.current = (text: string) => {
      chat.setInput(text);
      inputRef.current?.focus();
    };
    return () => {
      sidebarInputRef.current = null;
    };
  }, [chat.setInput, sidebarInputRef]);

  const { attachments, addAttachment, removeAttachment, clearAttachments, serializeAttachments } =
    useAttachments();

  const toggleTurbo = useCallback(() => {
    setMode((prev) => (prev === 'turbo' ? 'assistant' : 'turbo'));
    chat.resetChat();
  }, [chat]);

  const lastMsg = chat.messages[chat.messages.length - 1];
  const scrollTrigger =
    chat.messages.length +
    (lastMsg?.content?.length ?? 0) +
    (lastMsg?.reasoning?.length ?? 0) +
    (lastMsg?.parts?.reduce((acc, p) => acc + ('text' in p ? (p.text?.length ?? 0) : 1), 0) ?? 0) +
    (lastMsg?.toolCalls?.length ?? 0) +
    (lastMsg?.subagents?.size ?? 0);
  const { containerRef: chatContainerRef, endRef: chatEndRef } = useAutoScroll([scrollTrigger]);

  const handleSend = () => {
    const prompt = serializeAttachments(chat.input);
    if (prompt.trim()) {
      chat.sendMessage(prompt);
      clearAttachments();
      if (inputRef.current) {
        inputRef.current.style.height = '';
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    chat.setInput(e.target.value);
    const textarea = e.target;
    textarea.style.height = '0';
    textarea.style.height = `${Math.max(textarea.scrollHeight, 24)}px`;
  };

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      const filePath =
        e.dataTransfer.getData('application/x-lilka-file') || e.dataTransfer.getData('text/plain');
      if (filePath) {
        const fileName = filePath.split('/').pop() || filePath;
        addAttachment(fileName, filePath);
      }
    },
    [addAttachment],
  );

  const isTurbo = mode === 'turbo';
  const displayName = isTurbo ? 'Turbo' : 'Assistente';

  return (
    <div
      className={`lilka-agent-sidebar ${isDragOver ? 'drag-over' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="chat-header">
        <div className="chat-header__left">
          <button
            type="button"
            className={`chat-turbo-btn ${isTurbo ? 'chat-turbo-btn--active' : ''}`}
            onClick={toggleTurbo}
            disabled={!turboId}
            title={isTurbo ? 'Turbo ativado — consome mais tokens' : 'Ativar Turbo'}
          >
            <Icon name="zap" size={13} />
            Turbo
          </button>
          <SearchableSelect
            options={modelOptions}
            value={activeModelId || ''}
            onChange={handleModelChange}
            placeholder="Selecione um modelo..."
            searchPlaceholder="Buscar modelo ou provedor..."
            className="chat-header__model-select"
          />
        </div>
        <button
          type="button"
          className="chat-new-btn"
          onClick={() => chat.resetChat()}
          aria-label="Nova conversa"
          title="Nova conversa"
        >
          <Icon name="plus" size={14} />
        </button>
      </div>
      {activeInputModalities && (
        <div className="chat-header__badges">
          <ModalityBadges
            inputModalities={activeInputModalities}
            outputModalities={activeOutputModalities}
            compact
          />
        </div>
      )}

      <div className="chat-thread" ref={chatContainerRef}>
        {chat.messages.length === 0 && !isDragOver && (
          <div className="chat-empty">
            <div className="chat-empty__icon">
              <Icon name={mode === 'turbo' ? 'zap' : 'bot'} size={32} />
            </div>
            <Typography variant="body" color="surface-variant">
              Converse com {displayName}
            </Typography>
            <div className="chat-empty__suggestions">
              <button
                type="button"
                className="chat-empty__suggestion"
                onClick={() => {
                  chat.setInput('O que você pode fazer?');
                }}
              >
                O que você pode fazer?
              </button>
              <button
                type="button"
                className="chat-empty__suggestion"
                onClick={() => {
                  chat.setInput('Me ajude com uma tarefa');
                }}
              >
                Me ajude com uma tarefa
              </button>
            </div>
          </div>
        )}
        {chat.messages.map((msg, index) => {
          const isLastAssistant = msg.role === 'assistant' && index === chat.messages.length - 1;
          return (
            <ChatMessage
              key={`${msg.role}-${msg.timestamp?.getTime()}-${msg.content.slice(0, 20)}`}
              role={msg.role === 'agency' ? 'assistant' : msg.role}
              content={msg.content}
              isError={msg.isError}
              reasoning={msg.reasoning}
              isReasoning={msg.isReasoning}
              toolCalls={msg.toolCalls}
              subagents={msg.subagents}
              parts={msg.parts}
              isStreaming={isLastAssistant && chat.isExecuting}
              onNavigate={handleNavigate}
            />
          );
        })}
        {chat.isExecuting &&
          (chat.messages.length === 0 ||
            chat.messages[chat.messages.length - 1]?.role !== 'assistant') && <TypingIndicator />}
        <div ref={chatEndRef} />
      </div>

      {attachments.length > 0 && (
        <div className="chat-attachment-bar sidebar-attachment-bar">
          {attachments.map((a) => (
            <FileAttachmentChip
              key={a.id}
              name={a.name}
              extension={a.extension}
              onRemove={() => removeAttachment(a.id)}
            />
          ))}
        </div>
      )}

      <div className="chat-input-bar">
        <textarea
          ref={inputRef}
          className="chat-input-field"
          value={chat.input}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          placeholder="Mensagem..."
          disabled={!activeAgentId}
          rows={1}
        />
        <button
          type="button"
          className="chat-send-button"
          onClick={handleSend}
          disabled={(!chat.input.trim() && attachments.length === 0) || !activeAgentId}
          aria-label="Enviar"
        >
          <Icon name="send" size={14} />
        </button>
      </div>
    </div>
  );
};
