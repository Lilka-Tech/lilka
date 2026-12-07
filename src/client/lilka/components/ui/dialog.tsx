import { type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';
import styles from './dialog.module.css';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Width preset; `custom` uses `width`. */
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'custom';
  width?: number | string;
  /** Blocks Escape and backdrop dismissal while an async action is running. */
  pending?: boolean;
  closeOnBackdrop?: boolean;
  role?: 'dialog' | 'alertdialog';
  className?: string;
  bodyClassName?: string;
  /** Element focused when the dialog opens; falls back to the first focusable child. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Where the modal sits. Anchored panels (notifications) use top-right. */
  placement?: 'center' | 'top-right';
  /** Accessible name when no visible title is rendered. */
  ariaLabel?: string;
  /** Explicit id list for aria-describedby when the description lives in the body. */
  describedById?: string;
  /** Hide the header close button. */
  hideClose?: boolean;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The single modal primitive. Built on the native `<dialog>` element so focus
 * trapping, Escape, inert background content and top-layer stacking are owned
 * by the browser instead of re-implemented per feature.
 *
 * Rules for callers: never nest another overlay manually, never set z-index,
 * and always give the dialog an accessible name (title or ariaLabel).
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  width,
  pending = false,
  closeOnBackdrop = true,
  role = 'dialog',
  className,
  bodyClassName,
  initialFocusRef,
  placement = 'center',
  ariaLabel,
  describedById,
  hideClose = false,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const openRef = useRef(open);
  openRef.current = open;
  const suppressCloseRef = useRef(false);
  const initialFocusRefLatest = useRef(initialFocusRef);
  initialFocusRefLatest.current = initialFocusRef;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Prefer a control in the body over the header close button, so opening a
      // form dialog lands the caret on the first field.
      const body = dialog.querySelector<HTMLElement>('[data-dialog-body]');
      const target =
        initialFocusRefLatest.current?.current ?? body?.querySelector<HTMLElement>(FOCUSABLE) ?? dialog.querySelector<HTMLElement>(FOCUSABLE) ?? dialog;
      target.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    // Unmounting while open must still return focus to the opener; close()
    // performs that restoration synchronously.
    return () => {
      if (dialog.open) {
        suppressCloseRef.current = true;
        dialog.close();
      }
    };
  }, [open]);

  // The dialog element stays mounted so close() can restore focus to the opener.
  return (
    <dialog
      ref={ref}
      className={cn(styles.dialog, className)}
      data-placement={placement}
      role={role}
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={describedById ?? (description ? descriptionId : undefined)}
      aria-label={title ? undefined : ariaLabel}
      onCancel={(event) => {
        event.preventDefault();
        if (!pendingRef.current) closeRef.current();
      }}
      onClose={() => {
        // A native close (e.g. a <form method="dialog"> submit) bypasses the
        // React state: keep the owner in sync. Our own close() runs after the
        // open prop flipped, so openRef guards against a duplicate call.
        if (openRef.current && !suppressCloseRef.current) closeRef.current();
      }}
      onClick={(event) => {
        if (!closeOnBackdrop || pendingRef.current) return;
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const outside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
        if (outside) closeRef.current();
      }}
    >
      {open ? (
        <div
          className={styles.frame}
          style={width != null ? { width: `min(${typeof width === 'number' ? `${width}px` : width}, calc(100vw - 32px))` } : undefined}
          data-size={width == null ? size : 'custom'}
        >
          {title || !hideClose ? (
            <header className={styles.header}>
              <div className={styles.heading}>
                {title ? (
                  <h2 id={titleId} className={styles.title}>
                    {title}
                  </h2>
                ) : null}
                {description ? (
                  <p id={descriptionId} className={styles.description}>
                    {description}
                  </p>
                ) : null}
              </div>
              {hideClose ? null : (
                <button
                  type="button"
                  className={styles.close}
                  aria-label={uiText('components.close.dialog.ae0b45')}
                  onClick={() => {
                    if (!pendingRef.current) closeRef.current();
                  }}
                  disabled={pending}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              )}
            </header>
          ) : null}
          {children != null ? (
            <div data-dialog-body className={cn(styles.body, bodyClassName, !title && !bodyClassName && styles.bodyBare)}>
              {children}
            </div>
          ) : null}
          {footer ? <footer className={styles.footer}>{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
