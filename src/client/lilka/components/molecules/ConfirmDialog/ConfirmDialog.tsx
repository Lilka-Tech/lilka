import type React from 'react';
import { useEffect, useId, useRef } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import { Typography } from '../../ui/typography';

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
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  variant = 'danger',
  isPending = false,
  errorMessage = null,
  onConfirm,
  onCancel,
}) => {
  const dialogRef = useRef<HTMLElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const descriptionId = `${idBase}-description`;
  const errorId = errorMessage ? `${idBase}-error` : undefined;
  const ariaDescribedBy = errorId ? `${descriptionId} ${errorId}` : descriptionId;
  const pendingLabel = variant === 'danger' ? 'Excluindo...' : 'Confirmando...';

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    return () => {
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isPending) onCancel();
        return;
      }

      if (e.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusableElements = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');

      if (focusableElements.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (e.shiftKey && document.activeElement === firstElement) {
        e.preventDefault();
        lastElement.focus();
        return;
      }

      if (!e.shiftKey && document.activeElement === lastElement) {
        e.preventDefault();
        firstElement.focus();
      }
    };

    window.addEventListener('keydown', handler);

    return () => {
      window.removeEventListener('keydown', handler);
    };
  }, [isOpen, isPending, onCancel]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      if (cancelButtonRef.current?.disabled) {
        dialogRef.current?.focus();
        return;
      }

      cancelButtonRef.current?.focus();
    });

    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCancel = () => {
    if (isPending) return;
    onCancel();
  };

  return (
    <div className="fixed inset-0 z-[75] grid place-items-center overflow-auto bg-[oklch(0.2_0.01_300_/_0.45)] p-4">
      <button
        type="button"
        className="absolute inset-0 cursor-default border-0 bg-transparent"
        aria-label="Cancelar diálogo"
        tabIndex={-1}
        onClick={handleCancel}
        disabled={isPending}
      />
      <section
        ref={dialogRef}
        className="floating-layer relative z-[1] flex max-h-[calc(100dvh-32px)] w-[min(400px,calc(100vw-32px))] flex-col gap-[var(--spacing-4)] overflow-auto rounded-[var(--radius-lg)] border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-[var(--spacing-6)] outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={ariaDescribedBy}
        tabIndex={-1}
      >
        <div className="flex items-start gap-[var(--spacing-3)]">
          <div className="min-w-0 flex-1">
            <Typography variant="title" id={titleId}>
              {title}
            </Typography>
          </div>
          <Button className="min-h-11 min-w-11 shrink-0" variant="ghost" size="icon" aria-label="Fechar diálogo" onClick={handleCancel} disabled={isPending}>
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>
        <Typography id={descriptionId} className="min-w-0 whitespace-pre-wrap break-words" variant="body" color="surface-variant">
          {message}
        </Typography>
        {errorMessage && (
          <Typography id={errorId} className="min-w-0 whitespace-pre-wrap break-words" variant="label" color="error" role="alert">
            {errorMessage}
          </Typography>
        )}
        <div className="flex flex-wrap justify-end gap-[var(--spacing-3)]">
          <Button ref={cancelButtonRef} className="min-h-11" variant="ghost" size="sm" onClick={handleCancel} disabled={isPending}>
            {cancelLabel}
          </Button>
          <Button className="min-h-11" variant={variant} size="sm" onClick={onConfirm} disabled={isPending}>
            {isPending ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  );
};
