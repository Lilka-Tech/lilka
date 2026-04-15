import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { ChatMessage, TypingIndicator } from '@/client/lilka/components/molecules/ChatMessage';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { SearchableSelect } from '@/client/lilka/components/molecules/SearchableSelect';
import { useAttachments } from '@/client/lilka/hooks/useAttachments';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import { trpc } from '@/client/lilka/service';
import { useAgentChat } from '../../../hooks/useAgentChat';
import { useModels } from '../../../hooks/useModels';
import { ModalityBadges } from '../../ModalityBadges/ModalityBadges';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import { cn } from '@/client/lilka/lib/utils';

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
  const activeModelName = (activeAgent as any)?.model?.name;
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
      className={cn(
        'relative flex h-full w-full flex-col border-2 border-transparent bg-[hsl(var(--surface-container-high))] transition-colors',
        isDragOver && 'border-accent',
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="flex shrink-0 items-center justify-between gap-[var(--spacing-2)] border-b border-[var(--outline-variant)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
        <div className="flex min-w-0 flex-1 items-center gap-[var(--spacing-2)]">
          <button
            type="button"
            className={cn(
              'flex cursor-pointer items-center gap-[var(--spacing-1)] whitespace-nowrap rounded-md border border-[var(--outline-variant)] bg-transparent px-[var(--spacing-2)] py-[var(--spacing-1)] font-sans text-xs font-medium text-[var(--on-surface-variant)] transition-colors enabled:hover:border-[var(--warning)] enabled:hover:bg-[hsl(var(--surface-container))] enabled:hover:text-[var(--warning)] disabled:cursor-default disabled:opacity-35',
              isTurbo &&
                'bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] border-[var(--warning)] text-[var(--warning)] enabled:hover:bg-[color-mix(in_srgb,var(--warning)_25%,transparent)]',
            )}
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
            className="min-w-0 flex-1"
          />
        </div>
        <button
          type="button"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[var(--outline-variant)] bg-transparent text-[var(--on-surface-variant)] transition-colors hover:border-accent hover:bg-[var(--accent-container)] hover:text-accent"
          onClick={() => chat.resetChat()}
          aria-label="Nova conversa"
          title="Nova conversa"
        >
          <Icon name="plus" size={14} />
        </button>
      </div>
      {activeInputModalities && (
        <div className="px-[var(--spacing-3)] pb-[var(--spacing-1)]">
          <ModalityBadges
            inputModalities={activeInputModalities}
            outputModalities={activeOutputModalities}
            compact
          />
        </div>
      )}

      <div
        className="relative flex flex-1 min-h-0 flex-col overflow-y-auto p-[var(--spacing-4)]"
        ref={chatContainerRef}
      >
        {chat.messages.length === 0 && !isDragOver && (
          <div className="flex flex-1 flex-col items-center justify-center gap-[var(--spacing-3)] text-center">
            <div className="text-[var(--on-surface-variant)] opacity-30">
              <Icon name={mode === 'turbo' ? 'zap' : 'bot'} size={32} />
            </div>
            <Typography variant="body" color="surface-variant">
              Converse com {displayName}
            </Typography>
            <div className="mt-[var(--spacing-2)] flex flex-col gap-[var(--spacing-2)]">
              <button
                type="button"
                className="cursor-pointer rounded-md border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] px-[var(--spacing-3)] py-[var(--spacing-2)] font-sans text-xs text-[var(--on-surface-variant)] transition-colors hover:border-accent hover:bg-[hsl(var(--surface-container-high))] hover:text-[var(--on-surface)]"
                onClick={() => {
                  chat.setInput('O que você pode fazer?');
                }}
              >
                O que você pode fazer?
              </button>
              <button
                type="button"
                className="cursor-pointer rounded-md border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] px-[var(--spacing-3)] py-[var(--spacing-2)] font-sans text-xs text-[var(--on-surface-variant)] transition-colors hover:border-accent hover:bg-[hsl(var(--surface-container-high))] hover:text-[var(--on-surface)]"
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
        <div className="flex flex-wrap gap-[var(--spacing-1)] border-t border-[var(--outline-variant)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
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

      <div className="mx-[var(--spacing-3)] mb-[var(--spacing-3)] mt-[var(--spacing-2)] flex shrink-0 items-end gap-[var(--spacing-2)] rounded-md border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))] p-[var(--spacing-3)] transition-colors focus-within:border-accent">
        <textarea
          ref={inputRef}
          className="max-h-[30vh] min-h-[24px] flex-1 resize-none overflow-y-auto border-0 bg-transparent font-sans text-sm leading-[1.5] text-[var(--on-surface)] outline-none disabled:opacity-50 placeholder:text-[var(--on-surface-variant)]"
          value={chat.input}
          onChange={handleTextareaChange}
          onKeyDown={handleKeyDown}
          placeholder="Mensagem..."
          disabled={!activeAgentId}
          rows={1}
        />
        <button
          type="button"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-accent text-[var(--on-accent)] transition-colors enabled:hover:bg-[var(--accent-hover)] disabled:cursor-default disabled:opacity-30"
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
