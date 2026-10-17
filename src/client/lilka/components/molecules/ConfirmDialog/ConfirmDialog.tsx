import { useModalFocus } from '@/client/lilka/hooks/useModalFocus';
import type React from 'react';
import type { CSSProperties } from 'react';
import { useId, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  isPending?: boolean;
  errorMessage?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = uiText('components.confirm.81b4b6'),
  cancelLabel = uiText('components.cancel.c111e0'),
  variant = 'danger',
  isPending = false,
  errorMessage = null,
  onConfirm,
  onCancel,
}) => {
  const dialogRef = useModalFocus(isOpen, onCancel, isPending);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const descriptionId = `${idBase}-description`;
  const errorId = errorMessage ? `${idBase}-error` : undefined;
  const ariaDescribedBy = errorId ? `${descriptionId} ${errorId}` : descriptionId;
  const pendingLabel = variant === 'danger' ? uiText('components.deleting.8cd49b') : uiText('components.confirming.a36b5a');
  const iconName = variant === 'danger' ? 'Trash' : 'Check';
  const iconColor = variant === 'danger' ? 'var(--lk-err)' : 'var(--lk-accent)';
  const iconBackground = variant === 'danger' ? 'var(--lk-err-soft)' : 'var(--lk-accent-soft)';
  const confirmButtonStyle: CSSProperties =
    variant === 'danger'
      ? {
          minHeight: 36,
          height: 36,
          color: '#fff',
          background: 'var(--lk-err)',
          borderColor: 'var(--lk-err)',
        }
      : { minHeight: 36, height: 36 };
  const overlayStyle: CSSProperties = {
    position: 'fixed',
    inset: 0,
    zIndex: 300,
    display: 'grid',
    placeItems: 'center',
    overflow: 'auto',
    padding: 16,
    background: 'oklch(0.12 0.01 300 / 0.62)',
  };
  const dialogStyle: CSSProperties = {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    flexDirection: 'column',
    width: 'min(460px, calc(100vw - 32px))',
    maxHeight: 'calc(100dvh - 32px)',
    overflow: 'hidden',
    border: '1px solid var(--lk-border)',
    borderRadius: 'var(--lk-r-lg)',
    background: 'var(--lk-panel)',
    color: 'var(--lk-fg)',
    boxShadow: 'var(--lk-sh-pop)',
    outline: 'none',
  };

  if (!isOpen) return null;

  const handleCancel = () => {
    if (isPending) return;
    onCancel();
  };

  return (
    <div style={overlayStyle}>
      <button
        type="button"
        style={{ position: 'absolute', inset: 0, cursor: 'default', border: 0, background: 'transparent' }}
        aria-label={uiText('components.cancel.dialog.68a38b')}
        tabIndex={-1}
        onClick={handleCancel}
        disabled={isPending}
      />
      <section ref={dialogRef} style={dialogStyle} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={ariaDescribedBy} tabIndex={-1}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            padding: '16px 18px 14px',
            borderBottom: '1px solid var(--lk-divider)',
          }}
        >
          <div
            style={{
              display: 'grid',
              width: 32,
              height: 32,
              flexShrink: 0,
              placeItems: 'center',
              border: '1px solid',
              borderRadius: 'var(--lk-r-md)',
              background: iconBackground,
              borderColor: `color-mix(in oklab, ${iconColor} 26%, var(--lk-border))`,
              color: iconColor,
            }}
            aria-hidden="true"
          >
            <Icon name={iconName} size="sm" />
          </div>
          <div style={{ minWidth: 0, flex: 1, paddingTop: 4 }}>
            <h2 id={titleId} style={{ margin: 0, color: 'var(--lk-fg)', fontSize: 15, fontWeight: 700, lineHeight: '20px' }}>
              {title}
            </h2>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={uiText('components.close.dialog.ae0b45')}
            onClick={handleCancel}
            disabled={isPending}
            style={{ width: 30, minWidth: 30, height: 30, minHeight: 30, flexShrink: 0 }}
          >
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>
        <p
          id={descriptionId}
          style={{
            minWidth: 0,
            margin: 0,
            padding: '17px 18px 20px',
            color: 'var(--lk-fg-2)',
            fontSize: 14,
            lineHeight: '20px',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
          }}
        >
          {message}
        </p>
        {errorMessage && (
          <p
            id={errorId}
            style={{
              minWidth: 0,
              margin: '0 18px 18px',
              padding: 10,
              borderRadius: 'var(--lk-r-sm)',
              background: 'var(--lk-err-soft)',
              color: 'var(--lk-err)',
              fontSize: 12,
              lineHeight: '18px',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
            }}
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '12px 18px 16px',
            borderTop: '1px solid var(--lk-divider)',
            background: 'var(--lk-bg-2)',
          }}
        >
          <Button ref={cancelButtonRef} variant="ghost" size="sm" onClick={handleCancel} disabled={isPending} style={{ minHeight: 36, height: 36 }}>
            {cancelLabel}
          </Button>
          <Button variant={variant === 'danger' ? 'default' : 'accent'} size="sm" onClick={onConfirm} disabled={isPending} style={confirmButtonStyle}>
            {isPending ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  );
};
