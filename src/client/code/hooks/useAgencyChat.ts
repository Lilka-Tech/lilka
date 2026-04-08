import { useCallback, useState } from 'react';
import { trpc } from '@/client/shared/service';
import type { ChatMessageWithChunks } from '@/client/shared/types';

export function useAgencyChat() {
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);

  const sendMessage = useCallback(async (prompt: string) => {
    const userMessage: ChatMessageWithChunks = { role: 'user', content: prompt, timestamp: new Date() };
    setMessages((prev) => [...prev, userMessage]);
    setIsStreaming(true);

    try {
      const assistantMessage: ChatMessageWithChunks = { role: 'assistant', content: 'Streaming response will appear here...', timestamp: new Date(), parts: [] };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error) {
      const errorMessage: ChatMessageWithChunks = { role: 'assistant', content: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`, timestamp: new Date(), isError: true };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsStreaming(false);
    }
  }, [selectedAgentId]);

  return { messages, isStreaming, selectedAgentId, setSelectedAgentId, sendMessage, clearMessages: () => setMessages([]) };
}
