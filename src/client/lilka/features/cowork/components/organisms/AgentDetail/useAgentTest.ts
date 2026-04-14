import type { RefObject } from 'react';
import { useCallback } from 'react';
import type { Attachment } from '@/client/lilka/hooks/useAttachments';
import { useAttachments } from '@/client/lilka/hooks/useAttachments';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { ChatMessageWithChunks } from '../../../hooks/useAgentChat';
import { useAgentChat } from '../../../hooks/useAgentChat';

interface UseAgentTestOptions {
  agentId: string;
}

export interface AgentTestState {
  chat: ReturnType<typeof useAgentChat>;
  attachments: Attachment[];
  addAttachment: (name: string, path: string) => void;
  removeAttachment: (id: string) => void;
  handleSend: () => void;
  chatContainerRef: RefObject<HTMLDivElement | null>;
  chatEndRef: RefObject<HTMLDivElement | null>;
}

export function useAgentTest({ agentId }: UseAgentTestOptions): AgentTestState {
  const chat = useAgentChat({ agentId });
  const { attachments, addAttachment, removeAttachment, clearAttachments, serializeAttachments } =
    useAttachments();
  const lastMsg = chat.messages[chat.messages.length - 1];
  const scrollTrigger =
    chat.messages.length +
    (lastMsg?.content?.length ?? 0) +
    (lastMsg?.reasoning?.length ?? 0) +
    (lastMsg?.parts?.reduce(
      (acc: number, p: any) => acc + ('text' in p ? (p.text?.length ?? 0) : 1),
      0,
    ) ?? 0) +
    (lastMsg?.toolCalls?.length ?? 0) +
    (lastMsg?.subagents?.size ?? 0);
  const { containerRef: chatContainerRef, endRef: chatEndRef } = useAutoScroll([scrollTrigger]);

  const handleSend = useCallback(() => {
    const prompt = serializeAttachments(chat.input);
    if (prompt.trim()) {
      chat.sendMessage(prompt);
      clearAttachments();
    }
  }, [chat, serializeAttachments, clearAttachments]);

  return {
    chat,
    attachments,
    addAttachment,
    removeAttachment,
    handleSend,
    chatContainerRef,
    chatEndRef,
  };
}
