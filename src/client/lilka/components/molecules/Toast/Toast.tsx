import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './Toast.module.css';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastProps {
  message: string;
  type?: 'error' | 'success' | 'info';
  duration?: number;
  action?: ToastAction;
  onClose: () => void;
  /** Renders inside a viewport instead of fixing itself to the corner. */
  inline?: boolean;
}

export const Toast: React.FC<ToastProps> = ({ message, type = 'info', duration = 5000, action, onClose, inline = false }) => {
  const [isVisible, setIsVisible] = useState(true);
  const reducedMotion = useReducedMotion();
  const autoCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }

    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    setIsVisible(false);
    closeTimerRef.current = setTimeout(onClose, reducedMotion ? 0 : 180);
  }, [clearTimers, onClose, reducedMotion]);

  useEffect(() => {
    if (duration <= 0) return clearTimers;

    autoCloseTimerRef.current = setTimeout(dismiss, duration);

    return clearTimers;
  }, [clearTimers, dismiss, duration]);

  const tone: Record<NonNullable<ToastProps['type']>, { bg: string; fg: string; border: string; icon: IconName }> = {
    error: { bg: 'var(--lk-err-soft)', fg: 'var(--lk-err)', border: 'var(--lk-err)', icon: 'Flag' },
    success: { bg: 'var(--lk-ok-soft)', fg: 'var(--lk-ok)', border: 'var(--lk-ok)', icon: 'Check' },
    info: { bg: 'var(--lk-info-soft)', fg: 'var(--lk-info)', border: 'var(--lk-info)', icon: 'File' },
  };

  const currentTone = tone[type];
  const role = type === 'error' ? 'alert' : 'status';
  const ariaLive = type === 'error' ? 'assertive' : 'polite';
  const closeLabel = type === 'error' ? uiText('components.close.alert.676c1c') : uiText('components.dismiss.notice.6e68f7');

  return (
    <div
      className={`${styles.toast} ${inline ? styles.toastInline : styles.toastFixed}`}
      style={{
        border: `1px solid color-mix(in oklab, ${currentTone.border} 42%, var(--lk-border))`,
        background: currentTone.bg,
        color: currentTone.fg,
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? 'translateY(0)' : 'translateY(6px)',
      }}
      role={role}
      aria-live={ariaLive}
    >
      <Inline gap={8} align="start" className={styles.content}>
        <span className={styles.iconWrap} aria-hidden="true">
          <Icon name={currentTone.icon} size="sm" />
        </span>
        <span className={styles.message}>{message}</span>
        {action ? (
          <button
            type="button"
            className={styles.actionButton}
            onClick={() => {
              action.onClick();
              dismiss();
            }}
          >
            {action.label}
          </button>
        ) : null}
        <button type="button" onClick={dismiss} aria-label={closeLabel} className={styles.closeButton}>
          <Icon name="X" size="sm" aria-hidden="true" />
        </button>
      </Inline>
    </div>
  );
};

interface ToastRendererProps {
  toast: { message: string; type: 'error' | 'success' | 'info' } | null;
  hideToast: () => void;
}

export const ToastRenderer: React.FC<ToastRendererProps> = ({ toast, hideToast }) => {
  if (!toast) return null;
  return <Toast message={toast.message} type={toast.type} onClose={hideToast} />;
};

export const useToast = () => {
  const [toast, setToast] = useState<{
    message: string;
    type: 'error' | 'success' | 'info';
  } | null>(null);

  const showError = (message: string) => setToast({ message, type: 'error' });
  const showSuccess = (message: string) => setToast({ message, type: 'success' });
  const showInfo = (message: string) => setToast({ message, type: 'info' });
  const hideToast = () => setToast(null);

  return { toast, showError, showSuccess, showInfo, hideToast };
};
