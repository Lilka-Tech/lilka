import type React from 'react';
import { useId } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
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
  const idBase = useId();
  const descriptionId = `${idBase}-description`;
  const errorId = errorMessage ? `${idBase}-error` : undefined;
  const pendingLabel = variant === 'danger' ? uiText('components.deleting.8cd49b') : uiText('components.confirming.a36b5a');
  const iconName = variant === 'danger' ? 'Trash' : 'Check';
  const iconColor = variant === 'danger' ? 'var(--lk-err)' : 'var(--lk-accent)';
  const iconBackground = variant === 'danger' ? 'var(--lk-err-soft)' : 'var(--lk-accent-soft)';

  return (
    <Dialog
      open={isOpen}
      onClose={onCancel}
      pending={isPending}
      role={variant === 'danger' ? 'alertdialog' : 'dialog'}
      size="sm"
      describedById={errorId ? `${descriptionId} ${errorId}` : descriptionId}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 24,
              height: 24,
              flexShrink: 0,
              borderRadius: 'var(--lk-r-sm)',
              background: iconBackground,
              color: iconColor,
            }}
          >
            <Icon name={iconName} size="sm" />
          </span>
          {title}
        </span>
      }
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending}>
            {cancelLabel}
          </Button>
          <Button
            variant={variant === 'danger' ? 'default' : 'accent'}
            size="sm"
            onClick={onConfirm}
            disabled={isPending}
            style={variant === 'danger' ? { color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' } : undefined}
          >
            {isPending ? pendingLabel : confirmLabel}
          </Button>
        </>
      }
    >
      <p id={descriptionId} style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {message}
      </p>
      {errorMessage ? (
        <p
          id={errorId}
          role="alert"
          style={{
            margin: '12px 0 0',
            padding: 10,
            borderRadius: 'var(--lk-r-sm)',
            background: 'var(--lk-err-soft)',
            color: 'var(--lk-err)',
            fontSize: 12,
            lineHeight: '18px',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
          }}
        >
          {errorMessage}
        </p>
      ) : null}
    </Dialog>
  );
};
