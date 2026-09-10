import { type CSSProperties, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { DIFF_COMMENT_POPOVER_WIDTH } from './diffSelectionModel';

const popoverStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 10000,
  width: DIFF_COMMENT_POPOVER_WIDTH,
  maxWidth: 'calc(100vw - 24px)',
  boxSizing: 'border-box',
  padding: 12,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 28%, var(--lk-border))',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-pop)',
  pointerEvents: 'auto',
};

export function DiffSelectionCommentPopover({
  top,
  left,
  selectedText,
  comment,
  editing,
  filePath,
  line,
  onCommentChange,
  onCancel,
  onSubmit,
  onDelete,
}: {
  top: number;
  left: number;
  selectedText: string;
  comment: string;
  editing: boolean;
  filePath: string;
  line: number;
  onCommentChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  onDelete?: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
    const length = textareaRef.current?.value.length ?? 0;
    textareaRef.current?.setSelectionRange(length, length);
  }, []);

  const popover = (
    <div data-diff-selection-ui="comment" style={{ ...popoverStyle, top, left }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          marginBottom: 9,
          color: 'var(--lk-fg)',
          fontFamily: 'var(--lk-ff-sans)',
          fontSize: 11.5,
          fontWeight: 650,
        }}
      >
        <span
          style={{
            width: 22,
            height: 22,
            display: 'grid',
            placeItems: 'center',
            borderRadius: 6,
            background: 'var(--lk-accent-soft)',
            color: 'var(--lk-accent)',
          }}
        >
          <Icon name="Chat" size="sm" />
        </span>
        {editing ? uiText('chat.edit.comment.bc6a0d') : uiText('chat.comment.on.selection.8af6f4')}
      </div>
      <div
        style={{
          marginBottom: 9,
          padding: '7px 9px',
          borderLeft: '2px solid var(--lk-accent)',
          borderRadius: '2px 6px 6px 2px',
          background: 'color-mix(in oklab, var(--lk-accent) 7%, var(--lk-bg-2))',
          color: 'var(--lk-fg-2)',
          fontSize: 10.5,
          fontFamily: 'var(--lk-ff-mono)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={selectedText}
      >
        “{selectedText}”
      </div>
      <textarea
        ref={textareaRef}
        className="lk-input"
        value={comment}
        onInput={(event) => onCommentChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            onSubmit();
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            onCancel();
          }
        }}
        placeholder={uiText('components.comment.on.the.selected.text.23c41e')}
        aria-label={uiText('chat.comment.on.a03f21', { value0: filePath, value1: line })}
        style={{
          width: '100%',
          minHeight: 68,
          maxHeight: 160,
          resize: 'vertical',
          fontSize: 11.5,
          lineHeight: 1.45,
          boxSizing: 'border-box',
        }}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginTop: 6 }}>
        <div>
          {editing && onDelete ? (
            <button type="button" className="lk-btn lk-ghost lk-sm" onClick={onDelete}>
              {uiText('chat.delete.8e7c13')}
            </button>
          ) : null}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="lk-btn lk-ghost lk-sm" onClick={onCancel}>
            {uiText('components.cancel.c111e0')}
          </button>
          <button type="button" className="lk-btn lk-primary lk-sm" disabled={!comment.trim()} onClick={onSubmit}>
            {editing ? uiText('chat.save.93bf2d') : uiText('chat.add.to.chat.a253ae')}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(popover, document.body);
}
