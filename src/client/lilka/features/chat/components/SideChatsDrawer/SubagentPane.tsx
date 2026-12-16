import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { ackPendingSideChatComment, drainPendingSideChatComments } from '@/client/lilka/features/chat/sideChatTargets';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { uploadAttachments } from '../../uploadAttachments';
import { ChatComposer, type ChatComposerAttachment, type CommandInvocation } from '../ChatComposer';
import { MessagesList } from '../MessagesList';
import { notifyReviewCommentAdded, type SelectionSourceKind } from '../SelectionComment/universalSelectionEvents';
import styles from './SubagentPane.module.css';
import { SubagentTopBar } from './SubagentTopBar';

export interface SubagentPaneProps {
  conversation: ConversationResponse;
  /** Agent to answer in this subagent (inherited from the parent). */
  agentId?: string | null;
  /** Workspace path shared with the parent chat. */
  workspaceCwd?: string | null;
  /** True only when this pane is the visible tab; inactive tabs keep server-side
   * generation running but pause live UI attachment. */
  active: boolean;
  /** Back action returning to the chat list (user side chats). Hidden when absent. */
  onBack?: () => void;
  /** When true (user-created side chat), show the "send main chat context" toggle.
   * Agent-created subagents pass false and only see the read-only indicator. */
  editableContext?: boolean;
  /** True when this child conversation was spawned as a delegated subagent. */
  isSubagent?: boolean;
  /** Other subagents/side chats of the same parent, for the top-bar switcher dropdown. */
  siblings?: Array<{ id: string; title: string; generating: boolean; unread: boolean; isSubagent?: boolean; userControlled?: boolean }>;
  activeId?: string | null;
  onSelectSibling?: (id: string) => void;
  onCreateSibling?: () => void;
  creatingSibling?: boolean;
  onError?: (message: string) => void;
  onInfo?: (message: string) => void;
}

/**
 * SubagentPane — renders a single subagent (persisted child conversation) with
 * the same message stream + composer used by the main chat, pointed at the
 * child id. Each mounted pane owns its own `useConversationStream`, so multiple
 * subagents keep generating in parallel on the server even while only one tab is
 * visible.
 *
 * The subagent's `parentHistoryAccess` flag (fixed at creation) is surfaced
 * read-only in a small header strip so the user can tell whether this subagent
 * shares the parent's history or runs isolated.
 */
export function SubagentPane({
  conversation,
  agentId,
  workspaceCwd,
  active,
  onBack,
  editableContext = false,
  isSubagent = false,
  siblings,
  activeId,
  onSelectSibling,
  onCreateSibling,
  creatingSibling,
  onError,
  onInfo,
}: SubagentPaneProps) {
  const [draftValue, setDraftValue] = useState('');
  const updateConversation = trpc.conversationRouter.updateConversation.useMutation();
  const utils = trpc.useUtils();
  const [draftAttachments, setDraftAttachments] = useState<ChatComposerAttachment[]>([]);

  const context: WorkspaceContextInput | undefined = workspaceCwd ? { currentPath: workspaceCwd } : undefined;

  const { messages, historyNavigation, streaming, isGenerating, error, canContinue, continueGeneration, resend, send, queue, cancel, respondToAcpUserPrompt } =
    useConversationStream({
      conversationId: conversation.id,
      agentId: agentId ?? undefined,
      context,
      surfaceActive: active,
    });

  const appendReviewComment = useCallback(
    (detail: { id?: string; filePath?: string; line?: number; content?: string; comment?: string; sourceKind?: SelectionSourceKind; autoSend?: boolean }) => {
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
            sourceKind: detail.sourceKind,
          },
        ];
      });
      notifyReviewCommentAdded({ conversationId: conversation.id, autoSend: Boolean(detail.autoSend) });
    },
    [conversation.id],
  );

  // Receive selection comments routed to THIS subagent (targetConversationId
  // matches). Comments land as review-comment attachments in the local draft,
  // exactly like the main chat's draft handling.
  useEffect(() => {
    for (const pending of drainPendingSideChatComments(conversation.id)) appendReviewComment(pending);

    const isForThisChat = (detail: { targetConversationId?: string } | undefined) => detail?.targetConversationId === conversation.id;
    const onAdd = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          id?: string;
          filePath?: string;
          line?: number;
          content?: string;
          comment?: string;
          sourceKind?: SelectionSourceKind;
          autoSend?: boolean;
          targetConversationId?: string;
        }>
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
    if (!agentId || updateConversation.isPending) return;
    if (!conversation.targetId) {
      const updated = await updateConversation.mutateAsync({ id: conversation.id, targetId: agentId });
      utils.conversationRouter.queryConversationById.setData({ id: conversation.id }, updated);
    }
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

  const historyShared = conversation.parentHistoryAccess !== false;
  const hasMessages = messages.length > 0;
  const effectiveIsSubagent = Boolean(isSubagent || conversation.isSubagent);
  const isUserControlled = Boolean(conversation.userControlled);
  const needsTakeover = effectiveIsSubagent && !isUserControlled;
  const setHistoryAccess = trpc.conversationRouter.setSideChatHistoryAccess.useMutation({
    onSuccess: (updated) => {
      utils.conversationRouter.queryConversationById.setData({ id: conversation.id }, updated);
    },
    onError: (mutationError) => onError?.(mutationError.message),
  });
  const takeOverSubagent = trpc.conversationRouter.takeOverSubagent.useMutation({
    onSuccess: (updated) => {
      utils.conversationRouter.queryConversationById.setData({ id: conversation.id }, updated);
      if (conversation.parentConversationId) {
        void utils.conversationRouter.querySideChildren.invalidate({ parentConversationId: conversation.parentConversationId as never });
      }
    },
    onError: (mutationError) => onError?.(mutationError.message),
  });

  const handleTakeControl = async () => {
    if (isGenerating) {
      await cancel().catch(() => {});
    }
    await takeOverSubagent.mutateAsync({ conversationId: conversation.id });
  };

  return (
    <div className={styles.root} style={{ display: active ? 'flex' : 'none' }}>
      <SubagentTopBar
        title={conversation.title}
        shared={historyShared}
        editableContext={editableContext && !effectiveIsSubagent}
        isSubagent={effectiveIsSubagent}
        userControlled={isUserControlled}
        locked={hasMessages}
        pending={setHistoryAccess.isPending}
        onBack={onBack}
        onToggleContext={(next) => setHistoryAccess.mutate({ conversationId: conversation.id, parentHistoryAccess: next })}
        siblings={siblings}
        activeId={activeId ?? conversation.id}
        onSelectSibling={onSelectSibling}
        onCreateSibling={onCreateSibling}
        creatingSibling={creatingSibling}
      />
      <Stack className={styles.body}>
        <MessagesList
          historyNavigation={historyNavigation}
          conversation={{ ...conversation, messages } as unknown as ConversationResponse}
          streaming={streaming}
          onRespondToAcpUserPrompt={respondToAcpUserPrompt}
        />
        {error && (
          <div className="px-5 py-1.5 text-[11.5px] text-err text-center" role="alert">
            <span>{error.message}</span>
            {canContinue ? (
              <button type="button" className="ml-2 underline font-semibold" onClick={() => void continueGeneration()}>
                {uiText('chat.continue.action')}
              </button>
            ) : resend ? (
              <button type="button" className="ml-2 underline font-semibold" onClick={() => void resend()}>
                {uiText('components.resend.7ab7bf')}
              </button>
            ) : null}
          </div>
        )}
        {!agentId ? (
          <p role="status" className="px-3 py-1 text-xs text-center">
            {uiText('sideChats.waitingAgent')}
          </p>
        ) : null}
        {updateConversation.isPending ? (
          <p role="status" className="px-3 py-1 text-xs text-center">
            {uiText('subagents.starting')}
          </p>
        ) : null}
        {needsTakeover ? (
          <div className={styles.takeoverBar} data-testid="subagent-takeover-bar">
            <div className={styles.takeoverInfo}>
              <Icon name="Agents" size="sm" className={styles.takeoverIcon} aria-hidden="true" />
              <span className={styles.takeoverText}>{isGenerating ? uiText('subagents.delegatedRunningBanner') : uiText('subagents.delegatedBanner')}</span>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={takeOverSubagent.isPending}
              data-testid="subagent-take-control-btn"
              onClick={() => void handleTakeControl()}
            >
              {takeOverSubagent.isPending ? uiText('subagents.takingControl') : uiText('subagents.takeControl')}
            </Button>
          </div>
        ) : (
          <ChatComposer
            composerId={conversation.id}
            value={draftValue}
            onValueChange={setDraftValue}
            attachments={draftAttachments}
            onAttachmentsChange={setDraftAttachments}
            placeholder={uiText('sideChats.composer.placeholder')}
            generating={isGenerating}
            sendDisabled={!agentId || updateConversation.isPending}
            projectId={typeof conversation.projectId === 'string' ? conversation.projectId : null}
            onSend={(text, attachments, command) => submit(text, attachments, command, 'send')}
            onQueue={(text, attachments, command) => submit(text, attachments, command, 'queue')}
            onStop={() => void cancel()}
            canContinue={canContinue}
            onContinue={() => void continueGeneration()}
          />
        )}
      </Stack>
    </div>
  );
}

export function SubagentPaneLoading() {
  return (
    <Inline role="status" gap={8} align="center" justify="center" className={styles.loading}>
      <span>{uiText('subagents.pane.loading')}</span>
    </Inline>
  );
}
