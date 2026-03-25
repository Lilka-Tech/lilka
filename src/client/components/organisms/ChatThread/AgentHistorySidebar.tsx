import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAgentChat } from '../../../hooks/useAgentChat';
import { trpc } from '../../../service';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatMessage } from '../../molecules/ChatMessage/ChatMessage';
import './AgentHistorySidebar.css';

interface Agent {
  id: string;
  name: string;
  description: string;
}

const DEFAULT_AGENT_NAME = 'Assistente Geral';

export const AgentHistorySidebar: React.FC = () => {
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [hasAutoSelected, setHasAutoSelected] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const chat = useAgentChat({ agentId: selectedAgentId });

  useEffect(() => {
    if (hasAutoSelected || !agents?.length) return;
    const defaultAgent = agents.find((a: Agent) => a.name === DEFAULT_AGENT_NAME);
    const agentToSelect = defaultAgent || agents[0];
    if (agentToSelect) {
      setSelectedAgentId(agentToSelect.id);
      setHasAutoSelected(true);
    }
  }, [agents, hasAutoSelected]);

  const messageCount = chat.messages.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on new message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messageCount]);

  const handleAgentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedAgentId(e.target.value);
    chat.resetChat();
  };

  const handleSend = () => {
    if (chat.input.trim()) {
      chat.sendMessage(chat.input);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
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
        const prefix = chat.input ? `${chat.input} ` : '';
        chat.setInput(`${prefix}[arquivo: ${fileName}] (${filePath})`);
      }
    },
    [chat],
  );

  const selectedAgentName = agents?.find((a: Agent) => a.id === selectedAgentId)?.name || 'Lilka';

  return (
    <div
      className={`lilka-agent-sidebar ${isDragOver ? 'drag-over' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="chat-header">
        <Typography variant="title" className="chat-header-title">
          Lilka
        </Typography>
        <select
          className="chat-agent-select"
          value={selectedAgentId}
          onChange={handleAgentChange}
        >
          {agents?.map((agent: Agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
      </div>

      <div className="chat-thread">
        {isDragOver && (
          <div className="chat-drop-overlay">
            <Typography variant="title" color="primary">
              Solte o arquivo aqui
            </Typography>
          </div>
        )}
        {chat.messages.length === 0 && !isDragOver && (
          <div className="chat-empty">
            <Typography variant="body" color="surface-variant">
              Converse com {selectedAgentName}
            </Typography>
          </div>
        )}
        {chat.messages.map((msg) => (
          <ChatMessage
            key={`${msg.role}-${msg.timestamp?.getTime()}-${msg.content.slice(0, 20)}`}
            role={msg.role === 'agency' ? 'assistant' : msg.role}
            content={msg.content}
            chunks={msg.chunks}
            isError={msg.isError}
            subagents={msg.subagents}
          />
        ))}
        <div ref={chatEndRef} />
      </div>

      <div className="chat-input-area">
        <div className="chat-input-row">
          <textarea
            ref={inputRef}
            className="chat-textarea"
            value={chat.input}
            onChange={(e) => chat.setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Mensagem..."
            disabled={!selectedAgentId || chat.isExecuting}
            rows={1}
          />
          <button
            type="button"
            className="chat-send-btn"
            onClick={handleSend}
            disabled={!chat.input.trim() || !selectedAgentId || chat.isExecuting}
            aria-label="Enviar"
          >
            <Icon name="send" size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};
