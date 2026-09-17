import { useCallback, useEffect, useState } from 'react';
import { ackPendingSideChatComment, drainPendingSideChatComments } from '@/client/lilka/features/chat/sideChatTargets';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { t as uiText } from '@/client/lilka/i18n';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { uploadAttachments } from '../../uploadAttachments';
import { ChatComposer, type ChatComposerAttachment, type CommandInvocation } from '../ChatComposer';
import { MessagesList } from '../MessagesList';

export interface SideChatPaneProps {
  conversation: ConversationResponse;
  /** Agent to answer in this side chat (inherited from the parent). */
  agentId?: string | null;
  /** Workspace path shared with the parent chat. */
  workspaceCwd?: string | null;
  /** True only when this pane is the visible tab; inactive tabs keep server-side
   * generation running but pause live UI attachment. */
  active: boolean;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

/**
 * SideChatPane — renders a single side chat (child conversation) with the same
 * message stream + composer used by the main chat, pointed at the child id.
 * Each mounted pane owns its own `useConversationStream`, so multiple side chats
 * keep generating in parallel on the server even while only one tab is visible.
 */
export function SideChatPane({ conversation, agentId, workspaceCwd, active, onError, onInfo }: SideChatPaneProps) {
  const [draftValue, setDraftValue] = useState('');
  const [draftAttachments, setDraftAttachments] = useState<ChatComposerAttachment[]>([]);

  const context: WorkspaceContextInput | undefined = workspaceCwd ? { currentPath: workspaceCwd } : undefined;

  const { messages, streaming, isGenerating, error, resend, send, queue, cancel, respondToAcpUserPrompt } = useConversationStream({
    conversationId: conversation.id,
    agentId: agentId ?? undefined,
    context,
    surfaceActive: active,
  });

  const appendReviewComment = useCallback(
    (detail: { id?: string; filePath?: string; line?: number; content?: string; comment?: string }) => {
      if (!detail?.filePath || !detail.comment) return;
      const filePath = detail.filePath;
      const comment = detail.comment;
      setDraftAttachments((current) => {
        const id = detail.id ?? crypto.randomUUID();
        if (current.some((attachment) => attachment.kind === 'review-comment' && attachment.id === id)) return current;
        ackPendingSideChatComment(conversation.id, id);
        return [
          ...current,
          {
            kind: 'review-comment',
            id,
            filePath,
            line: detail.line ?? 0,
            selectedText: detail.content ?? '',
            comment,
          },
        ];
      });
    },
    [conversation.id],
  );

  // Receive selection comments routed to THIS side chat (targetConversationId
  // matches). Comments land as review-comment attachments in the local draft,
  // exactly like the main chat's draft handling.
  useEffect(() => {
    for (const pending of drainPendingSideChatComments(conversation.id)) appendReviewComment(pending);

    const isForThisChat = (detail: { targetConversationId?: string } | undefined) => detail?.targetConversationId === conversation.id;
    const onAdd = (event: Event) => {
      const detail = (
        event as CustomEvent<{ id?: string; filePath?: string; line?: number; content?: string; comment?: string; targetConversationId?: string }>
      ).detail;
      if (!isForThisChat(detail)) return;
      appendReviewComment(detail);
    };
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; filePath?: string; line?: number; content?: string; comment?: string }>).detail;
      if (!detail?.id) return;
      setDraftAttachments((current) =>
        current.map((attachment) =>
          attachment.kind === 'review-comment' && attachment.id === detail.id
            ? {
                ...attachment,
                filePath: detail.filePath ?? attachment.filePath,
                line: detail.line ?? attachment.line,
                selectedText: detail.content ?? attachment.selectedText,
                comment: detail.comment ?? attachment.comment,
              }
            : attachment,
        ),
      );
    };
    const onRemove = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string }>).detail;
      if (!detail?.id) return;
      setDraftAttachments((current) => current.filter((attachment) => attachment.kind !== 'review-comment' || attachment.id !== detail.id));
    };
    window.addEventListener('lilka:work:add-review-to-chat', onAdd);
    window.addEventListener('lilka:work:update-review-to-chat', onUpdate);
    window.addEventListener('lilka:work:remove-review-from-chat', onRemove);
    return () => {
      window.removeEventListener('lilka:work:add-review-to-chat', onAdd);
      window.removeEventListener('lilka:work:update-review-to-chat', onUpdate);
      window.removeEventListener('lilka:work:remove-review-from-chat', onRemove);
    };
  }, [appendReviewComment, conversation.id]);

  const submit = async (text: string, attachments: ChatComposerAttachment[], command: CommandInvocation | undefined, mode: 'send' | 'queue') => {
    const uploaded = await uploadAttachments(attachments, (message) => onError?.(message));
    if (attachments.length > 0 && uploaded.length === 0 && text.trim().length === 0) return;
    if (uploaded.length < attachments.length) {
      onInfo?.(uiText('chat.attachment.s.failed.to.upload.a10a5e', { value0: attachments.length - uploaded.length }));
    }
    const payload = uploaded.length > 0 ? uploaded : undefined;
    if (mode === 'queue') await queue(text, payload, command);
    else await send(text, payload, command);
    setDraftValue('');
    setDraftAttachments([]);
  };

  return (
    <div style={{ display: active ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 }}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        <MessagesList
          conversation={{ ...conversation, messages } as unknown as ConversationResponse}
          streaming={streaming}
          onRespondToAcpUserPrompt={respondToAcpUserPrompt}
        />
        {error && (
          <div className="px-5 py-1.5 text-[11.5px] text-err text-center" role="alert">
            <span>{error.message}</span>
            {resend && (
              <button type="button" className="ml-2 underline font-semibold" onClick={() => void resend()}>
                {uiText('components.resend.7ab7bf')}
              </button>
            )}
          </div>
        )}
        <ChatComposer
          value={draftValue}
          onValueChange={setDraftValue}
          attachments={draftAttachments}
          onAttachmentsChange={setDraftAttachments}
          placeholder={uiText('sideChats.composer.placeholder')}
          generating={isGenerating}
          projectId={typeof conversation.projectId === 'string' ? conversation.projectId : null}
          onSend={(text, attachments, command) => submit(text, attachments, command, 'send')}
          onQueue={(text, attachments, command) => submit(text, attachments, command, 'queue')}
          onStop={() => void cancel()}
        />
      </div>
    </div>
  );
}

export function SideChatPaneLoading() {
  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--lk-text-muted)', fontSize: 12 }}>
      <span>{uiText('sideChats.pane.loading')}</span>
    </div>
  );
}
