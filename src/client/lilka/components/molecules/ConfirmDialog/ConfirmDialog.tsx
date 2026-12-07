import type React from 'react';
import { useId } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ConfirmDialog.module.css';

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
        <span className={styles.titleRow}>
          <span
            aria-hidden="true"
            className={styles.iconBadge}
            style={{ background: iconBackground, color: iconColor }}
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
            className={variant === 'danger' ? styles.dangerButton : undefined}
          >
            {isPending ? pendingLabel : confirmLabel}
          </Button>
        </>
      }
    >
      <p id={descriptionId} className={styles.message}>
        {message}
      </p>
      {errorMessage ? (
        <p
          id={errorId}
          role="alert"
          className={styles.error}
        >
          {errorMessage}
        </p>
      ) : null}
    </Dialog>
  );
};
