import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { ChatInput } from '@/client/lilka/components/molecules/ChatInput';
import {
  ChatMessage as ChatMessageMolecule,
  TypingIndicator,
} from '@/client/lilka/components/molecules/ChatMessage';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { AgencyChatMessage } from '../../../hooks/useAgencyChat';

interface AgencyChatProps {
  messages: AgencyChatMessage[];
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
  const { containerRef: chatContainerRef, endRef: chatEndRef } = useAutoScroll([
    messages.length,
    isExecuting,
  ]);

  return (
    <div className="flex flex-col gap-[var(--spacing-3)] rounded-md border border-[var(--outline-variant)] p-[var(--spacing-4)]">
      <Typography variant="label" color="surface-variant">
        Chat com Agência
      </Typography>
      <div
        className="flex flex-1 flex-col gap-[var(--spacing-3)] overflow-y-auto rounded-sm bg-[hsl(var(--surface-container))] p-[var(--spacing-2)]"
        ref={chatContainerRef}
      >
        {messages.map((msg, index) => {
          const isLastAssistant =
            (msg.role === 'agency' || msg.role === 'assistant') && index === messages.length - 1;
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
        onRemoveAttachment={() => {}}
        disabled={isExecuting}
      />
    </div>
  );
};
