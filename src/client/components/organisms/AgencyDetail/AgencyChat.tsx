import type React from 'react';
import { useEffect, useRef } from 'react';
import type { ChatMessageWithChunks } from '../../../hooks/useAgencyExecution';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatMessage as ChatMessageMolecule } from '../../molecules/ChatMessage/ChatMessage';

interface AgencyChatProps {
  messages: ChatMessageWithChunks[];
  input: string;
  isExecuting: boolean;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onKeyPress: (e: React.KeyboardEvent) => void;
}

export const AgencyChat: React.FC<AgencyChatProps> = ({
  messages,
  input,
  isExecuting,
  onInputChange,
  onSend,
  onKeyPress,
}) => {
  const chatEndRef = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Autoscroll when new messages arrive
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  return (
    <div className="agency-chat">
      <Typography variant="label" color="surface-variant">
        Chat com Agência
      </Typography>
      <div className="chat-messages">
        {messages.map((msg, index) => (
          <ChatMessageMolecule
            // biome-ignore lint/suspicious/noArrayIndexKey: Order is append-only
            key={index}
            role={msg.role}
            content={msg.content}
            timestamp={msg.timestamp}
            chunks={msg.chunks}
          />
        ))}
        <div ref={chatEndRef} />
      </div>
      <div className="chat-input-container">
        <textarea
          className="chat-input"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={onKeyPress}
          placeholder="Digite uma mensagem..."
          disabled={isExecuting}
        />
        <button
          type="button"
          className="chat-send-button"
          onClick={onSend}
          disabled={isExecuting || !input.trim()}
        >
          {isExecuting ? '...' : 'Enviar'}
        </button>
      </div>
    </div>
  );
};
