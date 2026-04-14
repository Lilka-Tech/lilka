import { useEditor } from '@client/lilka/features/code/contexts/EditorContext';
import { useAgencyChat } from '@client/lilka/features/code/hooks/useAgencyChat';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TypingIndicator } from '@/client/lilka/components/molecules/ChatMessage/ChatMessage';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { ChatMessageWithChunks } from '@/client/lilka/types';
import { EntityInfoPanel } from '../EntityInfoPanel';
import { EntityPicker } from '../EntityPicker';
import './ChatPanel.css';

function AgentBadge({ name }: { name: string }) {
  return <span className="chat-panel__agent-badge">{name}</span>;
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
      className={`chat-panel__message ${isUser ? 'chat-panel__message--user' : 'chat-panel__message--assistant'} ${msg.isError ? 'chat-panel__message--error' : ''} ${msg.agentName ? 'chat-panel__message--attributed' : ''}`}
    >
      {showBadge && msg.agentName && <AgentBadge name={msg.agentName} />}
      <div className="chat-panel__message-content">
        {msg.content}
        {showStreamingCursor && <span className="chat-panel__streaming-cursor" />}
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
    // Read value so the effect re-runs when the textarea content changes and
    // the scrollHeight reflects the updated DOM.
    void value;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      className="chat-panel__input"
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
  const { activeFilePath } = useEditor();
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
    <div className="chat-panel">
      <EntityPicker selection={selection} onSelect={setSelection} />
      <EntityInfoPanel selection={selection} />
      <div className="chat-panel__messages" ref={messagesContainerRef}>
        {messages.length === 0 && !showTypingIndicator && (
          <div className="chat-panel__empty">
            {selection ? `Chat with ${selection.name}` : 'Select an agent or agency to start'}
          </div>
        )}
        {messages.map((msg, i) => {
          const msgKey = `${msg.role}:${msg.timestamp?.getTime() ?? 0}:${msg.content.slice(0, 32)}:${i}`;
          return (
            <MessageBubble
              key={msgKey}
              msg={msg}
              isLast={i === messages.length - 1}
              isStreaming={isStreaming}
            />
          );
        })}
        {showTypingIndicator && <TypingIndicator />}
        <div ref={messagesEndRef} />
      </div>
      <div className="chat-panel__input-area">
        <AutoResizeTextarea
          placeholder={
            selection ? `Message ${selection.name}...` : 'Select an agent or agency first'
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!hasSelection || isStreaming}
        />
        <div className="chat-panel__input-actions">
          <span className="chat-panel__context-hint">
            {activeFilePath ? activeFilePath.split('/').pop() : 'No file context'}
          </span>
          <div className="chat-panel__input-buttons">
            {messages.length > 0 && (
              <button
                type="button"
                className="chat-panel__clear"
                onClick={clearMessages}
                title="Clear chat"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="chat-panel__send"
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
