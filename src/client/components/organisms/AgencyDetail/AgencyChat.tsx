import type React from 'react';
import type { AgencyChatMessage } from '../../../hooks/useAgencyChat';
import { useAutoScroll } from '../../../hooks/useAutoScroll';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatInput } from '../../molecules/ChatInput/ChatInput';
import { ChatMessage as ChatMessageMolecule, TypingIndicator } from '../../molecules/ChatMessage/ChatMessage';

interface AgencyChatProps {
  messages: AgencyChatMessage[];
  input: string;
  isExecuting: boolean;
  onInputChange: (value: string) => void;
  onSend: () => void;
}

const noop = () => {};

export const AgencyChat: React.FC<AgencyChatProps> = ({
  messages,
  input,
  isExecuting,
  onInputChange,
  onSend,
}) => {
  const { containerRef: chatContainerRef, endRef: chatEndRef } = useAutoScroll([messages.length, isExecuting]);

  return (
    <div className="agency-chat">
      <Typography variant="label" color="surface-variant">
        Chat com Agência
      </Typography>
      <div className="chat-messages" ref={chatContainerRef}>
        {messages.map((msg, index) => {
          const isLastAssistant =
            (msg.role === 'agency' || msg.role === 'assistant') &&
            index === messages.length - 1;
          return (
            <ChatMessageMolecule
              // biome-ignore lint/suspicious/noArrayIndexKey: Order is append-only
              key={index}
              role={msg.role}
              content={msg.content}
              timestamp={msg.timestamp}
              isError={msg.isError}
              isStreaming={isLastAssistant && isExecuting}
            />
          );
        })}
        {isExecuting &&
          (messages.length === 0 ||
            !['agency', 'assistant'].includes(messages[messages.length - 1]?.role)) && (
            <TypingIndicator />
          )}
        <div ref={chatEndRef} />
      </div>
      <ChatInput
        value={input}
        onChange={onInputChange}
        onSend={onSend}
        attachments={[]}
        onAddFileAttachment={noop}
        onAddTextAttachment={noop}
        onRemoveAttachment={noop}
        disabled={isExecuting}
      />
    </div>
  );
};
