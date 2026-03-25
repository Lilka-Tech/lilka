import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useAgentChat } from '../../../hooks/useAgentChat';
import { trpc } from '../../../service';
import { Avatar } from '../../atoms/Avatar/Avatar';
import { Select } from '../../atoms/Select/Select';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatMessage } from '../../molecules/ChatMessage/ChatMessage';
import { CommandInputMolecule } from '../../molecules/CommandInput/CommandInputMolecule';
import './AgentHistorySidebar.css';

interface Agent {
  id: string;
  name: string;
  description: string;
}

export const AgentHistorySidebar: React.FC = () => {
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();
  const chat = useAgentChat({ agentId: selectedAgentId });

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  // Reset chat when agent changes
  const handleAgentChange = (agentId: string) => {
    setSelectedAgentId(agentId);
    chat.resetChat();
  };

  const handleSend = () => {
    if (chat.input.trim()) {
      chat.sendMessage(chat.input);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="lilka-agent-sidebar">
      <div className="sidebar-header">
        <Avatar isMascot size="lg" initials="L" />
        <div>
          <Typography variant="title">Lilka Assist</Typography>
          <Typography variant="label" color="secondary">
            {chat.isExecuting ? 'Pensando...' : 'Online'}
          </Typography>
        </div>
      </div>

      <div className="agent-selector">
        <Select
          fullWidth
          value={selectedAgentId}
          onChange={(e) => handleAgentChange(e.target.value)}
        >
          <option value="">Selecione um agente...</option>
          {agents?.map((agent: Agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </Select>
      </div>

      <div className="chat-thread">
        {chat.messages.length === 0 && (
          <div className="chat-empty">
            <Typography variant="body" color="surface-variant">
              {selectedAgentId
                ? 'Envie uma mensagem para começar a conversar.'
                : 'Selecione um agente para iniciar.'}
            </Typography>
          </div>
        )}
        {chat.messages.map((msg) => (
          <ChatMessage
            key={`${msg.role}-${msg.timestamp?.getTime()}-${msg.content.slice(0, 20)}`}
            role={msg.role === 'agency' ? 'assistant' : msg.role}
            content={msg.content}
            chunks={msg.chunks}
          />
        ))}
        <div ref={chatEndRef} />
      </div>

      <div className="chat-input-area" onKeyDown={handleKeyDown}>
        <CommandInputMolecule
          value={chat.input}
          onChange={(e) => chat.setInput(e.target.value)}
          placeholder={selectedAgentId ? 'Peça para a Lilka...' : 'Selecione um agente primeiro'}
          disabled={!selectedAgentId || chat.isExecuting}
        />
      </div>
    </div>
  );
};
