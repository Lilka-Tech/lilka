import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './InboxPage.module.css';
import { InboxPanel } from './InboxPanel';

export interface InboxModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function InboxModal({ isOpen, onClose }: InboxModalProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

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
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => dialogRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <div className={styles.modalOverlay}>
      <button type="button" className={styles.modalBackdrop} aria-label={uiText('inbox.close.notifications.c99068')} onClick={onClose} />
      <section ref={dialogRef} className={styles.modalPanel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <InboxPanel layout="modal" onClose={onClose} titleId={titleId} />
      </section>
    </div>,
    document.body,
  );
}
