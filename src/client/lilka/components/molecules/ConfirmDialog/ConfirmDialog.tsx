import type React from 'react';
import type { CSSProperties } from 'react';
import { useEffect, useId, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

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
  const iconName = variant === 'danger' ? 'Trash' : 'Check';
  const iconColor = variant === 'danger' ? 'var(--lk-err)' : 'var(--lk-accent)';
  const iconBackground = variant === 'danger' ? 'var(--lk-err-soft)' : 'var(--lk-accent-soft)';
  const confirmButtonStyle: CSSProperties =
    variant === 'danger'
      ? {
          minHeight: 32,
          height: 32,
          color: '#fff',
          background: 'var(--lk-err)',
          borderColor: 'var(--lk-err)',
        }
      : { minHeight: 32, height: 32 };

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
    <div className="fixed inset-0 z-[75] grid place-items-center overflow-auto bg-[oklch(0.12_0.01_300_/_0.62)] p-4">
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
        className="relative z-[1] flex max-h-[calc(100dvh-32px)] w-[min(440px,calc(100vw-32px))] flex-col overflow-hidden rounded-[var(--lk-r-lg)] border border-[var(--lk-border)] bg-[var(--lk-panel)] text-[var(--lk-fg)] shadow-[var(--lk-sh-pop)] outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={ariaDescribedBy}
        tabIndex={-1}
      >
        <div className="flex items-start gap-3 border-b border-[var(--lk-divider)] px-4 py-3">
          <div
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[var(--lk-r-md)] border"
            style={{
              background: iconBackground,
              borderColor: `color-mix(in oklab, ${iconColor} 26%, var(--lk-border))`,
              color: iconColor,
            }}
            aria-hidden="true"
          >
            <Icon name={iconName} size="sm" />
          </div>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 id={titleId} className="m-0 text-[14px] font-bold leading-5 text-[var(--lk-fg)]">
              {title}
            </h2>
          </div>
          <Button
            className="shrink-0"
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="Fechar diálogo"
            onClick={handleCancel}
            disabled={isPending}
            style={{ minHeight: 28, height: 28, width: 28 }}
          >
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>
        <p id={descriptionId} className="m-0 min-w-0 whitespace-pre-wrap px-4 py-4 text-[13px] leading-5 text-[var(--lk-fg-2)] [overflow-wrap:anywhere]">
          {message}
        </p>
        {errorMessage && (
          <p
            id={errorId}
            className="mx-4 mb-4 mt-0 min-w-0 whitespace-pre-wrap rounded-[var(--lk-r-sm)] bg-[var(--lk-err-soft)] p-2 text-[12px] leading-5 text-[var(--lk-err)] [overflow-wrap:anywhere]"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-[var(--lk-divider)] bg-[var(--lk-bg-2)] px-4 py-3 sm:flex-row sm:flex-wrap sm:justify-end">
          <Button ref={cancelButtonRef} variant="ghost" size="sm" onClick={handleCancel} disabled={isPending} style={{ minHeight: 32, height: 32 }}>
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
