import { useCallback, useEffect, useRef, useState } from 'react';
import { TypingIndicator } from '@/client/lilka/components/molecules/ChatMessage/ChatMessage';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import { cn } from '@/client/lilka/lib/utils';
import type { ChatMessageWithChunks } from '@/client/lilka/types';
import { useEditor } from '../../../contexts/EditorContext';
import { useProject } from '../../../contexts/ProjectContext';
import { useAgencyChat } from '../../../hooks/useAgencyChat';
import { EntityInfoPanel } from './EntityInfoPanel';
import { EntityPicker } from './EntityPicker';

function AgentBadge({ name }: { name: string }) {
  return (
    <span className="mb-[2px] block text-[9px] font-semibold uppercase tracking-[0.5px] text-[color:var(--on-surface-variant)] opacity-60">
      {name}
    </span>
  );
}

interface MessageBubbleProps {
  msg: ChatMessageWithChunks;
  isLast?: boolean;
  isStreaming?: boolean;
}

function MessageBubble({ msg, isLast, isStreaming }: MessageBubbleProps) {
  const isUser = msg.role === 'user';
  const showBadge = !isUser && !!msg.agentName;
  const showStreamingCursor = !isUser && isLast && isStreaming;

  return (
    <div
      className={cn(
        'break-words border-b border-[color:var(--outline-variant)] px-3 py-2 text-[12px] leading-[1.5]',
        isUser
          ? 'bg-[color:var(--surface-container-high)] text-[color:var(--on-surface)]'
          : 'bg-transparent text-[color:var(--on-surface)]',
        msg.isError && 'text-[color:var(--error)]',
        msg.agentName && 'pt-1',
      )}
    >
      {showBadge && <AgentBadge name={msg.agentName!} />}
      <div className="whitespace-pre-wrap">
        {msg.content}
        {showStreamingCursor && (
          <span className="ml-[1px] inline-block h-[1em] w-1 flex-shrink-0 rounded-[1px] bg-[color:var(--on-surface-variant)] align-text-bottom leading-[0] animate-chat-panel-blink motion-reduce:animate-none motion-reduce:opacity-60" />
        )}
      </div>
    </div>
  );
}

function AutoResizeTextarea({
  value,
  onChange,
  onKeyDown,
  disabled,
  placeholder,
}: {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  disabled: boolean;
  placeholder: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      className="max-h-[120px] min-h-[20px] w-full resize-none overflow-y-auto rounded-none border-0 border-b border-[color:var(--outline)] bg-transparent px-2 py-1.5 font-[var(--font-family-base)] text-xs text-[color:var(--on-surface)] outline-none focus:border-b-[color:var(--on-surface-variant)] disabled:opacity-40"
      placeholder={placeholder}
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      disabled={disabled}
      rows={1}
    />
  );
}

export function ChatPanel() {
  const [input, setInput] = useState('');
  const { projectRoot } = useProject();
  const { openFiles, activeFilePath } = useEditor();
  const { messages, isStreaming, selection, setSelection, sendMessage, clearMessages } =
    useAgencyChat();
  const { containerRef: messagesContainerRef, endRef: messagesEndRef } = useAutoScroll([messages]);

  const hasSelection = !!selection;
  const hasAssistantMessage = messages.some((m) => m.role === 'assistant');
  const showTypingIndicator = isStreaming && !hasAssistantMessage;

  const handleSend = useCallback(() => {
    if (!input.trim() || !hasSelection) return;
    sendMessage(input.trim(), activeFilePath);
    setInput('');
  }, [input, hasSelection, sendMessage, activeFilePath]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex h-full flex-col border-l border-[color:var(--outline-variant)] bg-[color:var(--surface-basis)]">
      <EntityPicker selection={selection} onSelect={setSelection} />
      <EntityInfoPanel selection={selection} />
      <div className="flex flex-1 flex-col overflow-y-auto" ref={messagesContainerRef}>
        {messages.length === 0 && !showTypingIndicator && (
          <div className="flex h-full flex-1 items-center justify-center text-center text-[11px] text-[color:var(--on-surface-variant)] opacity-50">
            {hasSelection ? `Chat with ${selection!.name}` : 'Select an agent or agency to start'}
          </div>
        )}
        {messages.map((msg, i) => (
          <MessageBubble
            key={i}
            msg={msg}
            isLast={i === messages.length - 1}
            isStreaming={isStreaming}
          />
        ))}
        {showTypingIndicator && <TypingIndicator />}
        <div ref={messagesEndRef} />
      </div>
      <div className="border-t border-[color:var(--outline-variant)] p-2">
        <AutoResizeTextarea
          placeholder={
            hasSelection ? `Message ${selection!.name}...` : 'Select an agent or agency first'
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!hasSelection || isStreaming}
        />
        <div className="mt-1 flex items-center justify-between">
          <span className="font-[var(--font-family-mono)] text-[10px] text-[color:var(--on-surface-variant)] opacity-50">
            {activeFilePath ? activeFilePath.split('/').pop() : 'No file context'}
          </span>
          <div className="flex items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                className="cursor-pointer border-none bg-transparent px-2 py-1 font-[var(--font-family-base)] text-[11px] text-[color:var(--on-surface-variant)] opacity-50 [transition:opacity_var(--transition-fast)] hover:opacity-100"
                onClick={clearMessages}
                title="Clear chat"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="cursor-pointer border-none bg-transparent px-2 py-1 font-[var(--font-family-base)] text-[11px] font-medium text-[color:var(--on-surface-variant)] [transition:color_var(--transition-fast)] hover:text-[color:var(--on-surface)] disabled:cursor-not-allowed disabled:opacity-30"
              onClick={handleSend}
              disabled={!input.trim() || !hasSelection || isStreaming}
            >
              {isStreaming ? 'Thinking...' : 'Send'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
