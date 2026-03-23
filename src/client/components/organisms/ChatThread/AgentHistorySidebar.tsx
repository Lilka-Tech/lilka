import type React from 'react';
import { useState } from 'react';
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
  const [inputStr, setInputStr] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');

  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();

  return (
    <div className="lilka-agent-sidebar">
      <div className="sidebar-header">
        <Avatar isMascot size="lg" initials="L" />
        <div>
          <Typography variant="title">Lilka Assist</Typography>
          <Typography variant="label" color="secondary">
            Online
          </Typography>
        </div>
      </div>

      <div className="agent-selector">
        <Select
          fullWidth
          value={selectedAgentId}
          onChange={(e) => setSelectedAgentId(e.target.value)}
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
        <ChatMessage
          role="assistant"
          content="Olá! Eu sou a Lilka. Como posso ajudar com seus dados hoje?"
        />
        <ChatMessage role="user" content="Analise o arquivo aberto e me diga o que ele faz." />
        <ChatMessage
          role="assistant"
          content="Este arquivo implementa o design system utilizando componentes atômicos. Notei que você poderia refatorar o componente Button para..."
        />
      </div>

      <div className="chat-input-area">
        <CommandInputMolecule
          value={inputStr}
          onChange={(e) => setInputStr(e.target.value)}
          placeholder="Peça para a Lilka..."
        />
      </div>
    </div>
  );
};
