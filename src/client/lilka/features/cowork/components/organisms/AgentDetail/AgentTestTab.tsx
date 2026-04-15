import type React from 'react';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { ChatInput } from '@/client/lilka/components/molecules/ChatInput';
import { ChatMessage, TypingIndicator } from '@/client/lilka/components/molecules/ChatMessage';
import type { AgentTestState } from './useAgentTest';

interface AgentTestTabProps {
  test: AgentTestState;
  inputModalities?: string[] | null;
}

export const AgentTestTab: React.FC<AgentTestTabProps> = ({ test, inputModalities }) => {
  const { chat, attachments, removeAttachment, handleSend, chatContainerRef, chatEndRef } = test;

  const { messages, isExecuting, input, setInput, pendingApprovals, respondToApproval } = chat;

  return (
    <div className="flex flex-1 flex-col min-h-0 gap-[var(--spacing-3)] p-[var(--spacing-4)]">
      <div className="flex flex-1 min-h-0 flex-col rounded-lg border border-[var(--outline-variant)] bg-[hsl(var(--surface-container))]">
        <div
          className="flex flex-1 min-h-0 flex-col gap-[var(--spacing-3)] overflow-y-auto p-[var(--spacing-3)]"
          ref={chatContainerRef}
        >
          {messages.length === 0 && (
            <div className="flex flex-1 items-center justify-center">
              <Typography variant="body" color="surface-variant">
                Envie uma mensagem para testar o agente.
              </Typography>
            </div>
          )}
          {messages.map((msg, index) => {
            const isLastAssistant = msg.role === 'assistant' && index === messages.length - 1;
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
                isStreaming={isLastAssistant && isExecuting}
                pendingApprovals={isLastAssistant ? pendingApprovals : undefined}
                onRespondApproval={respondToApproval}
              />
            );
          })}
          {isExecuting &&
            (messages.length === 0 || messages[messages.length - 1]?.role !== 'assistant') && (
              <TypingIndicator />
            )}
          <div ref={chatEndRef} />
        </div>
      </div>
      <ChatInput
        value={input}
        onChange={setInput}
        onSend={handleSend}
        attachments={attachments}
        onRemoveAttachment={removeAttachment}
        disabled={isExecuting}
        placeholder="Digite uma mensagem para testar o agente..."
        inputModalities={inputModalities}
      />
    </div>
  );
};
