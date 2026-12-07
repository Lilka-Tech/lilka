import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { useActiveParentConversationId, useSideChatTargets } from '@/client/lilka/features/chat/sideChatTargets';
import { t as uiText } from '@/client/lilka/i18n';
import { DIFF_COMMENT_POPOVER_WIDTH } from './diffSelectionModel';
import styles from './DiffSelectionCommentPopover.module.css';

/** Where a selection comment should be delivered. */
export type CommentTarget = { kind: 'main' } | { kind: 'side'; conversationId: string } | { kind: 'side-new' };

export function DiffSelectionCommentPopover({
  top,
  left,
  comment,
  editing,
  filePath,
  line,
  parentConversationId,
  onCommentChange,
  onCancel,
  onSubmit,
  onDelete,
}: {
  top: number;
  left: number;
  comment: string;
  editing: boolean;
  filePath: string;
  line: number;
  /** Active conversation whose side chats are offered as targets (null: main only). */
  parentConversationId?: string | null;
  onCommentChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: (target: CommentTarget) => void;
  onDelete?: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSubmit = Boolean(comment.trim());
  const activeParent = useActiveParentConversationId();
  const resolvedParent = parentConversationId ?? activeParent;
  const sideChats = useSideChatTargets(resolvedParent);
  // Target value encoding: 'main' | 'new' | a side chat conversation id.
  const [targetValue, setTargetValue] = useState<string>('main');
  // The picker is available both for new comments and when editing (to move a
  // comment to a different chat). It only needs an active parent conversation.
  const showTargetPicker = Boolean(resolvedParent);

  const resolveTarget = (): CommentTarget => {
    if (targetValue === 'main') return { kind: 'main' };
    if (targetValue === 'new') return { kind: 'side-new' };
    return { kind: 'side', conversationId: targetValue };
  };

  useEffect(() => {
    textareaRef.current?.focus();
    const length = textareaRef.current?.value.length ?? 0;
    textareaRef.current?.setSelectionRange(length, length);
  }, []);

  const popover = (
    <div
      data-diff-selection-ui="comment"
      role="dialog"
      aria-label={uiText('components.comment.on.the.selected.text.23c41e')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
      style={{ position: 'fixed', top, left, width: DIFF_COMMENT_POPOVER_WIDTH }}
      className={styles.popover}
    >
      {showTargetPicker ? (
        <select
          aria-label={uiText('sideChats.send.target.aria')}
          value={targetValue}
          onChange={(event) => setTargetValue(event.target.value)}
          className={styles.select}
        >
          <option value="main">{uiText('sideChats.send.to.main')}</option>
          {sideChats.map((target) => (
            <option key={target.id} value={target.id}>
              {uiText('sideChats.send.to.side', { value0: target.title })}
            </option>
          ))}
          <option value="new">{uiText('sideChats.send.to.new')}</option>
        </select>
      ) : null}
      <textarea
        ref={textareaRef}
        value={comment}
        onInput={(event) => onCommentChange(event.currentTarget.value)}
        onFocus={(event) => {
          event.currentTarget.style.borderColor = 'var(--lk-accent)';
          event.currentTarget.style.boxShadow = '0 0 0 3px color-mix(in oklab, var(--lk-accent) 18%, transparent)';
        }}
        onBlur={(event) => {
          event.currentTarget.style.borderColor = 'var(--lk-border)';
          event.currentTarget.style.boxShadow = 'none';
        }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            onSubmit(resolveTarget());
          }
        }}
        placeholder={uiText('components.comment.on.the.selected.text.23c41e')}
        aria-label={uiText('chat.comment.on.a03f21', { value0: filePath, value1: line })}
        className={styles.textarea}
      />
      <Inline gap={6} align="center" justify="between" className={styles.footer}>
        <div>
          {editing && onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              aria-label={uiText('chat.delete.8e7c13')}
              title={uiText('chat.delete.8e7c13')}
              className={`${styles.iconButton} ${styles.deleteButton}`}
            >
              <Icon name="Trash" size="sm" />
            </button>
          ) : null}
        </div>
        <Inline gap={6} align="stretch">
          <button
            type="button"
            onClick={onCancel}
            aria-label={uiText('components.cancel.c111e0')}
            title={uiText('components.cancel.c111e0')}
            className={styles.iconButton}
          >
            <Icon name="X" size="sm" />
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => onSubmit(resolveTarget())}
            aria-label={editing ? uiText('chat.save.93bf2d') : uiText('chat.add.to.chat.a253ae')}
            title={editing ? uiText('chat.save.93bf2d') : uiText('chat.add.to.chat.a253ae')}
            className={`${styles.iconButton} ${styles.submitButton}`}
            style={{
              background: canSubmit ? 'var(--lk-accent)' : 'color-mix(in oklab, var(--lk-accent) 30%, var(--lk-bg-3))',
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              opacity: canSubmit ? 1 : 0.6,
            }}
          >
            <Icon name="Check" size="sm" />
          </button>
        </Inline>
      </Inline>
    </div>
  );

  return createPortal(popover, document.body);
}
