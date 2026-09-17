import { type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';

export interface RenameDialogProps {
  isOpen: boolean;
  initialValue: string;
  isPending?: boolean;
  errorMessage?: string | null;
  title?: string;
  description?: string;
  inputLabel?: string;
  cancelLabel?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (nextTitle: string) => void;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.35)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 1200,
};

const dialogStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 12,
  boxShadow: 'var(--lk-sh-pop)',
  padding: 20,
  width: 'min(400px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  overflow: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  position: 'relative',
  zIndex: 1,
};

const inputStyle: CSSProperties = {
  padding: '10px 12px',
  minHeight: 44,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  fontSize: 13,
  overflowWrap: 'anywhere',
};

const dialogButtonStyle: CSSProperties = {
  minHeight: 44,
};

const getFocusableElements = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');

const focusFirstDialogControl = (container: HTMLElement | null, preferred?: HTMLElement | null) => {
  if (!container) return;
  const focusTarget = preferred ?? getFocusableElements(container)[0];
  focusTarget?.focus();
};

const trapDialogFocus = (event: ReactKeyboardEvent<HTMLElement>, container: HTMLElement | null) => {
  if (event.key !== 'Tab' || !container) return;
  const focusableElements = getFocusableElements(container);
  if (focusableElements.length === 0) {
    event.preventDefault();
    return;
  }
  const firstElement = focusableElements[0];
  const lastElement = focusableElements.at(-1);
  if (!lastElement) return;
  if (event.shiftKey && document.activeElement === firstElement) {
    event.preventDefault();
    lastElement.focus();
  } else if (!event.shiftKey && document.activeElement === lastElement) {
    event.preventDefault();
    firstElement.focus();
  }
};

/**
 * RenameDialog — small modal with a single text input used to rename a
 * conversation. Kept local to the chat feature (the shared ConfirmDialog does
 * not accept a free-form input).
 */
export function RenameDialog({
  isOpen,
  initialValue,
  isPending = false,
  errorMessage = null,
  title = uiText('chat.rename.conversation.4fd6e2'),
  description = uiText('chat.choose.a.short.title.to.find.this.conversation.in.769bc2'),
  inputLabel = uiText('chat.new.conversation.title.e518a7'),
  cancelLabel = uiText('chat.keep.current.title.ea1fb7'),
  confirmLabel = uiText('chat.save.title.2fb017'),
  onCancel,
  onConfirm,
}: RenameDialogProps) {
  const [value, setValue] = useState(initialValue);
  const dialogRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) setValue(initialValue);
  }, [isOpen, initialValue]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isPending, onCancel]);

  useEffect(() => {
    if (!isOpen) {
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
      return;
    }
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      focusFirstDialogControl(dialogRef.current, inputRef.current);
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (!isOpen) return null;

  const trimmed = value.trim();
  const canConfirm = !isPending && trimmed.length > 0 && trimmed !== initialValue.trim();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    onConfirm(trimmed);
  };

  return (
    <div style={overlayStyle}>
      <button
        type="button"
        aria-label={uiText('chat.cancel.renaming.the.conversation.5b76be')}
        onClick={() => {
          if (!isPending) onCancel();
        }}
        style={{ position: 'absolute', inset: 0, border: 0, background: 'transparent', cursor: 'default' }}
      />
      <form
        onSubmit={handleSubmit}
        style={dialogStyle}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-dialog-title"
        aria-describedby={errorMessage ? 'rename-dialog-help rename-dialog-error' : 'rename-dialog-help'}
        onKeyDown={(event) => trapDialogFocus(event, dialogRef.current)}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div id="rename-dialog-title" style={{ fontSize: 14, fontWeight: 600, color: 'var(--lk-fg)' }}>
              {title}
            </div>
            <div id="rename-dialog-help" style={{ marginTop: 3, fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
              {description}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={uiText('chat.cancel.renaming.the.conversation.5b76be')}
            onClick={onCancel}
            disabled={isPending}
            type="button"
            style={dialogButtonStyle}
          >
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={isPending}
          aria-label={inputLabel}
          aria-describedby={errorMessage ? 'rename-dialog-error' : 'rename-dialog-help'}
          aria-invalid={errorMessage ? true : undefined}
          style={inputStyle}
          maxLength={200}
        />
        {errorMessage && (
          <div id="rename-dialog-error">
            <InlineStatus tone="error" compact>
              {errorMessage}
            </InlineStatus>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending} type="button" style={dialogButtonStyle}>
            {cancelLabel}
          </Button>
          <Button variant="primary" size="sm" disabled={!canConfirm} type="submit" style={dialogButtonStyle}>
            {isPending ? uiText('common.saving') : confirmLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
