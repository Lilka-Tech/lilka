import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Toggle } from '@/client/lilka/components/molecules/Toggle/Toggle';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu/ActionMenu';
import { ackPendingSideChatComment, drainPendingSideChatComments } from '@/client/lilka/features/chat/sideChatTargets';
import { useConversationStream } from '@/client/lilka/hooks/useConversationStream';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { uploadAttachments } from '../../uploadAttachments';
import { ChatComposer, type ChatComposerAttachment, type CommandInvocation } from '../ChatComposer';
import { MessagesList } from '../MessagesList';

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
  /** Other subagents/side chats of the same parent, for the top-bar switcher dropdown. */
  siblings?: Array<{ id: string; title: string; generating: boolean; unread: boolean }>;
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

  // Receive selection comments routed to THIS subagent (targetConversationId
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
  const setHistoryAccess = trpc.conversationRouter.setSideChatHistoryAccess.useMutation({
    onSuccess: (updated) => {
      utils.conversationRouter.queryConversationById.setData({ id: conversation.id }, updated);
    },
    onError: (mutationError) => onError?.(mutationError.message),
  });

  return (
    <div style={{ display: active ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0, minWidth: 0 }}>
      <SubagentTopBar
        shared={historyShared}
        editableContext={editableContext}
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
        <ChatComposer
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
        />
      </div>
    </div>
  );
}

/** Top bar for a side chat: a back-to-list action, a dropdown to switch between
 * the parent's other subagents/side chats (with a per-item "generating" dot and a
 * "new side chat" action), plus a "send main chat context" selector. The selector
 * is interactive only for user-created side chats (`editableContext`) and is locked
 * once the chat has its first message. Agent subagents pass `editableContext=false`
 * and only see the read-only indicator. */
function SubagentTopBar({
  shared,
  editableContext,
  locked,
  pending,
  onBack,
  onToggleContext,
  siblings,
  activeId,
  onSelectSibling,
  onCreateSibling,
  creatingSibling,
}: {
  shared: boolean;
  editableContext: boolean;
  locked: boolean;
  pending: boolean;
  onBack?: () => void;
  onToggleContext: (next: boolean) => void;
  siblings?: Array<{ id: string; title: string; generating: boolean; unread: boolean }>;
  activeId?: string | null;
  onSelectSibling?: (id: string) => void;
  onCreateSibling?: () => void;
  creatingSibling?: boolean;
}) {
  const label = shared ? uiText('subagents.historyAccess.on') : uiText('subagents.historyAccess.off');
  const NEW_SIDE_CHAT = '__new_side_chat__';
  const otherSiblings = (siblings ?? []).filter((sibling) => sibling.id !== activeId);
  const menuItems: ActionMenuItem<string>[] = [
    ...otherSiblings.map((sibling) => ({
      action: sibling.id,
      label: sibling.title,
      icon: sibling.generating ? (
        <span role="img" aria-label={uiText('subagents.generating')} data-testid="subagent-generating-dot" style={generatingDotStyle} />
      ) : (
        <Icon name="Chat" size="sm" style={{ width: 13, height: 13, color: 'var(--lk-fg-4)' }} />
      ),
    })),
    ...(onCreateSibling
      ? [
          {
            action: NEW_SIDE_CHAT,
            label: uiText('work.newSideChat'),
            icon: <Icon name="Plus" size="sm" style={{ width: 13, height: 13 }} />,
            separatorBefore: otherSiblings.length > 0,
            disabled: Boolean(creatingSibling),
          } as ActionMenuItem<string>,
        ]
      : []),
  ];
  const showSwitcher = menuItems.length > 0 && (onSelectSibling || onCreateSibling);

  return (
    <div
      data-testid="subagent-topbar"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '5px 10px',
        borderBottom: '1px solid var(--lk-border)',
        flexShrink: 0,
        minHeight: 34,
      }}
    >
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label={uiText('sideChats.backToList')}
          title={uiText('sideChats.backToList')}
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 26,
            height: 26,
            flexShrink: 0,
            padding: 0,
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'var(--lk-bg-2)',
            color: 'var(--lk-fg-2)',
            cursor: 'pointer',
          }}
        >
          <Icon name="ChevL" size="sm" style={{ width: 14, height: 14 }} />
        </button>
      ) : null}

      {editableContext ? (
        <div
          data-testid="subagent-context-toggle"
          data-shared={shared ? 'true' : 'false'}
          title={locked ? uiText('sideChats.contextLocked') : uiText('sideChats.sendMainContext')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            color: locked ? 'var(--lk-fg-4)' : 'var(--lk-fg-2)',
            fontSize: 11.5,
          }}
        >
          <Icon
            name="Layers"
            size="sm"
            style={{ width: 13, height: 13, flexShrink: 0, color: shared && !locked ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }}
          />
          <span>{uiText('sideChats.sendMainContext')}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', margin: '-10px -8px', flexShrink: 0 }}>
            <Toggle
              on={shared}
              disabled={locked || pending}
              ariaLabel={uiText('sideChats.sendMainContext')}
              onChange={(next) => onToggleContext(next)}
            />
          </span>
        </div>
      ) : (
        <span
          data-testid="subagent-history-access"
          data-shared={shared ? 'true' : 'false'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--lk-fg-4)', fontSize: 11 }}
          title={label}
        >
          <Icon name="Layers" size="sm" style={{ width: 11, height: 11, flexShrink: 0, color: shared ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
          <span>{label}</span>
        </span>
      )}

      <div style={{ flex: 1 }} />

      {showSwitcher ? (
        <ActionMenu<string>
          ariaLabel={uiText('sideChats.switch')}
          minWidth={220}
          items={menuItems}
          onAction={(action) => {
            if (action === NEW_SIDE_CHAT) onCreateSibling?.();
            else onSelectSibling?.(action);
          }}
          trigger={(open, toggle) => (
            <button
              type="button"
              aria-label={uiText('sideChats.switch')}
              title={uiText('sideChats.switch')}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={toggle}
              style={{
                display: 'grid',
                placeItems: 'center',
                width: 26,
                height: 26,
                flexShrink: 0,
                padding: 0,
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg-2)',
                cursor: 'pointer',
              }}
            >
              <Icon name="Chev" size="sm" style={{ width: 14, height: 14 }} />
            </button>
          )}
        />
      ) : null}
    </div>
  );
}

const generatingDotStyle: CSSProperties = {
  width: 8,
  height: 8,
  borderRadius: '50%',
  background: 'var(--lk-accent)',
  flexShrink: 0,
};

export function SubagentPaneLoading() {
  return (
    <div
      role="status"
      style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--lk-text-muted)', fontSize: 12 }}
    >
      <span>{uiText('subagents.pane.loading')}</span>
    </div>
  );
}
