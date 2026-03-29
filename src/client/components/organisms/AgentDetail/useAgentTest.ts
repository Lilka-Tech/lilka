import { useCallback } from 'react';
import type { RefObject } from 'react';
import { useAgentChat } from '../../../hooks/useAgentChat';
import type { ChatMessageWithChunks } from '../../../hooks/useAgentChat';
import { useAttachments } from '../../../hooks/useAttachments';
import type { Attachment } from '../../../hooks/useAttachments';
import { useAutoScroll } from '../../../hooks/useAutoScroll';

interface UseAgentTestOptions {
  agentId: string;
}

export interface AgentTestState {
  chat: ReturnType<typeof useAgentChat>;
  attachments: Attachment[];
  addFileAttachment: (file: File) => void;
  addTextAttachment: (text: string) => void;
  removeAttachment: (id: string) => void;
  clearAttachments: () => void;
  handleSend: () => void;
  chatContainerRef: RefObject<HTMLDivElement | null>;
  chatEndRef: RefObject<HTMLDivElement | null>;
}

export function useAgentTest({ agentId }: UseAgentTestOptions): AgentTestState {
  const chat = useAgentChat({ agentId });
  const { attachments, addFileAttachment, addTextAttachment, removeAttachment, clearAttachments } =
    useAttachments();
  const lastMsg = chat.messages[chat.messages.length - 1];
  const scrollTrigger =
    chat.messages.length +
    (lastMsg?.content?.length ?? 0) +
    (lastMsg?.reasoning?.length ?? 0) +
    (lastMsg?.parts?.reduce((acc: number, p: any) => acc + ('text' in p ? (p.text?.length ?? 0) : 1), 0) ?? 0) +
    (lastMsg?.toolCalls?.length ?? 0) +
    (lastMsg?.subagents?.size ?? 0);
  const { containerRef: chatContainerRef, endRef: chatEndRef } = useAutoScroll([scrollTrigger]);

  const handleSend = useCallback(() => {
    if (chat.input.trim() || attachments.length > 0) {
      chat.sendMessage(chat.input);
      clearAttachments();
    }
  }, [attachments.length, chat, clearAttachments]);

  return {
    chat,
    attachments,
    addFileAttachment,
    addTextAttachment,
    removeAttachment,
    clearAttachments,
    handleSend,
    chatContainerRef,
    chatEndRef,
  };
}
