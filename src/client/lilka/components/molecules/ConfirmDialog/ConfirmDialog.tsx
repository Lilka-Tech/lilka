import type React from 'react';
import { Button } from '@/client/lilka/components/ui/button';
import { Typography } from '../../atoms/typography';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  variant = 'danger',
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[9500] flex items-center justify-center bg-[var(--panel-translucent-high)] backdrop-blur-[12px]"
      onClick={onCancel}
    >
      <div
        className="floating-layer flex w-[90vw] max-w-[400px] flex-col gap-[var(--spacing-4)] rounded-[var(--radius-lg)] border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-[var(--spacing-6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <Typography variant="title">{title}</Typography>
        <Typography variant="body" color="surface-variant">
          {message}
        </Typography>
        <div className="flex justify-end gap-[var(--spacing-3)]">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={variant} size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
