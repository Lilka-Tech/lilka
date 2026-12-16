import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import type { SelectionSourceKind } from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';
import { useActiveParentConversationId, useHasSideChatHost, useSideChatTargets } from '@/client/lilka/features/chat/sideChatTargets';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './DiffSelectionCommentPopover.module.css';
import { DIFF_COMMENT_POPOVER_WIDTH } from './diffSelectionModel';

/** Where a selection comment should be delivered. */
export type CommentTarget = { kind: 'main' } | { kind: 'side'; conversationId: string } | { kind: 'side-new' };

export interface CommentSubmitOptions {
  /** Submit the comment straight to the agent instead of leaving it queued in the composer draft. */
  autoSend?: boolean;
}

function encodeCommentTarget(target?: CommentTarget): string {
  if (!target || target.kind === 'main') return 'main';
  if (target.kind === 'side-new') return 'new';
  return target.conversationId;
}

function iconForSource(sourceKind?: SelectionSourceKind): IconName {
  switch (sourceKind) {
    case 'web':
      return 'Web';
    case 'line':
      return 'Agency';
    case 'terminal':
      return 'Terminal';
    case 'message':
      return 'Chat';
    case 'file':
      return 'File';
    case 'code':
    case 'diff':
      return 'Code';
    default:
      return 'Prompt';
  }
}

export function DiffSelectionCommentPopover({
  top,
  left,
  comment,
  editing,
  filePath,
  line,
  selectedPreview,
  sourceKind,
  parentConversationId,
  initialTarget,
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
  /** Optional selected text snippet shown as context at the top of the popover. */
  selectedPreview?: string;
  /** Optional origin surface kind to pick an icon for the context header. */
  sourceKind?: SelectionSourceKind;
  /** Active conversation whose side chats are offered as targets (null: main only). */
  parentConversationId?: string | null;
  /** Previously chosen target when reopening a pinned comment. */
  initialTarget?: CommentTarget;
  onCommentChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: (target: CommentTarget, options?: CommentSubmitOptions) => void;
  onDelete?: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSubmit = Boolean(comment.trim());
  const activeParent = useActiveParentConversationId();
  const hasSideChatHost = useHasSideChatHost();
  const resolvedParent = parentConversationId ?? activeParent;
  const sideChats = useSideChatTargets(resolvedParent);
  const initialTargetKey = encodeCommentTarget(initialTarget);
  // Target value encoding: 'main' | 'new' | a side chat conversation id.
  const [targetValue, setTargetValue] = useState<string>(initialTargetKey);
  useEffect(() => {
    setTargetValue(initialTargetKey);
  }, [initialTargetKey]);
  // The picker is available only when both an active parent conversation AND a
  // side-chat host (Project Work) are present; Home cleanly hides side-chat options.
  const showTargetPicker = Boolean(resolvedParent) && hasSideChatHost;
  const effectiveTargetValue = targetValue === 'main' || targetValue === 'new' || sideChats.some((target) => target.id === targetValue) ? targetValue : 'main';

  const resolveTarget = (): CommentTarget => {
    if (!showTargetPicker || effectiveTargetValue === 'main') return { kind: 'main' };
    if (effectiveTargetValue === 'new') return { kind: 'side-new' };
    return { kind: 'side', conversationId: effectiveTargetValue };
  };

  useEffect(() => {
    textareaRef.current?.focus();
    const length = textareaRef.current?.value.length ?? 0;
    textareaRef.current?.setSelectionRange(length, length);
  }, []);

  const contextLabel = line > 0 ? `${filePath}:${line}` : filePath;
  const previewText = selectedPreview?.replace(/\s+/g, ' ').trim() ?? '';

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
      {previewText ? (
        <div className={styles.contextHeader} title={`${contextLabel}\n${previewText}`}>
          <div className={styles.contextSource}>
            <Icon name={iconForSource(sourceKind)} size="sm" className={styles.contextIcon} />
            <span className={styles.contextPath}>{contextLabel}</span>
          </div>
          <div className={styles.contextQuote}>{previewText}</div>
        </div>
      ) : null}
      {showTargetPicker ? (
        <select
          aria-label={uiText('sideChats.send.target.aria')}
          value={effectiveTargetValue}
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
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            onSubmit(resolveTarget(), !editing && event.shiftKey ? { autoSend: true } : undefined);
          }
        }}
        placeholder={uiText('components.comment.on.the.selected.text.23c41e')}
        aria-label={line > 0 ? uiText('chat.comment.on.a03f21', { value0: filePath, value1: line }) : uiText('chat.comment.on.source', { value0: filePath })}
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
            className={editing ? `${styles.iconButton} ${styles.submitButton}` : styles.iconButton}
            data-disabled={!canSubmit ? 'true' : undefined}
          >
            <Icon name="Check" size="sm" />
          </button>
          {!editing ? (
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => onSubmit(resolveTarget(), { autoSend: true })}
              aria-label={uiText('chat.selection.sendNow')}
              title={uiText('chat.selection.sendNow')}
              className={`${styles.iconButton} ${styles.submitButton}`}
              data-disabled={!canSubmit ? 'true' : undefined}
            >
              <Icon name="Send" size="sm" />
            </button>
          ) : null}
        </Inline>
      </Inline>
    </div>
  );

  return createPortal(popover, document.body);
}
