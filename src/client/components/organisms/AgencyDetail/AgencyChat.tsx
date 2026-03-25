import type React from 'react';
import { useEffect, useRef } from 'react';
import type { ChatMessageWithChunks } from '../../../hooks/useAgencyExecution';
import { useAttachments } from '../../../hooks/useAttachments';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatInput } from '../../molecules/ChatInput/ChatInput';
import { ChatMessage as ChatMessageMolecule } from '../../molecules/ChatMessage/ChatMessage';

interface AgencyChatProps {
  messages: ChatMessageWithChunks[];
  input: string;
  isExecuting: boolean;
  onInputChange: (value: string) => void;
  onSend: () => void;
}

export const AgencyChat: React.FC<AgencyChatProps> = ({
  messages,
  input,
  isExecuting,
  onInputChange,
  onSend,
}) => {
  const chatEndRef = useRef<HTMLDivElement>(null);
  const { attachments, addFileAttachment, addTextAttachment, removeAttachment, clearAttachments } =
    useAttachments();

  // biome-ignore lint/correctness/useExhaustiveDependencies: Autoscroll when new messages arrive
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = () => {
    onSend();
    clearAttachments();
  };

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
      <ChatInput
        value={input}
        onChange={onInputChange}
        onSend={handleSend}
        attachments={attachments}
        onAddFileAttachment={addFileAttachment}
        onAddTextAttachment={addTextAttachment}
        onRemoveAttachment={removeAttachment}
        disabled={isExecuting}
      />
    </div>
  );
};
