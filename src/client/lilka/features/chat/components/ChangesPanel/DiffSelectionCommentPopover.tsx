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
  padding: 10,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 28%, var(--lk-border))',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-pop)',
  pointerEvents: 'auto',
};

const textareaStyle: CSSProperties = {
  width: '100%',
  minHeight: 76,
  maxHeight: 180,
  resize: 'vertical',
  boxSizing: 'border-box',
  padding: '9px 11px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff-sans)',
  fontSize: 12,
  lineHeight: 1.5,
  outline: 'none',
};

const iconButtonBaseStyle: CSSProperties = {
  display: 'inline-grid',
  placeItems: 'center',
  width: 30,
  height: 30,
  padding: 0,
  borderRadius: 8,
  cursor: 'pointer',
  border: '1px solid var(--lk-border)',
  background: 'transparent',
  color: 'var(--lk-fg-2)',
};

export function DiffSelectionCommentPopover({
  top,
  left,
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
  const canSubmit = Boolean(comment.trim());

  useEffect(() => {
    textareaRef.current?.focus();
    const length = textareaRef.current?.value.length ?? 0;
    textareaRef.current?.setSelectionRange(length, length);
  }, []);

  const popover = (
    <div data-diff-selection-ui="comment" style={{ ...popoverStyle, top, left }}>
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
            onSubmit();
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            onCancel();
          }
        }}
        placeholder={uiText('components.comment.on.the.selected.text.23c41e')}
        aria-label={uiText('chat.comment.on.a03f21', { value0: filePath, value1: line })}
        style={textareaStyle}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 8 }}>
        <div>
          {editing && onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              aria-label={uiText('chat.delete.8e7c13')}
              title={uiText('chat.delete.8e7c13')}
              style={{ ...iconButtonBaseStyle, borderColor: 'color-mix(in oklab, var(--lk-err) 35%, var(--lk-border))', color: 'var(--lk-err)' }}
            >
              <Icon name="Trash" size="sm" />
            </button>
          ) : null}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            onClick={onCancel}
            aria-label={uiText('components.cancel.c111e0')}
            title={uiText('components.cancel.c111e0')}
            style={iconButtonBaseStyle}
          >
            <Icon name="X" size="sm" />
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={onSubmit}
            aria-label={editing ? uiText('chat.save.93bf2d') : uiText('chat.add.to.chat.a253ae')}
            title={editing ? uiText('chat.save.93bf2d') : uiText('chat.add.to.chat.a253ae')}
            style={{
              ...iconButtonBaseStyle,
              border: '1px solid transparent',
              background: canSubmit ? 'var(--lk-accent)' : 'color-mix(in oklab, var(--lk-accent) 30%, var(--lk-bg-3))',
              color: 'var(--lk-on-accent, white)',
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              opacity: canSubmit ? 1 : 0.6,
            }}
          >
            <Icon name="Check" size="sm" />
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(popover, document.body);
}
