import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline } from '@/client/lilka/components/ui/layout';

export interface ToastProps {
  message: string;
  type?: 'error' | 'success' | 'info';
  duration?: number;
  onClose: () => void;
  /** Renders inside a viewport instead of fixing itself to the corner. */
  inline?: boolean;
}

export const Toast: React.FC<ToastProps> = ({ message, type = 'info', duration = 5000, onClose, inline = false }) => {
  const [isVisible, setIsVisible] = useState(true);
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
    closeTimerRef.current = setTimeout(onClose, 180);
  }, [clearTimers, onClose]);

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
      style={{
        position: inline ? 'relative' : 'fixed',
        right: inline ? undefined : 16,
        bottom: inline ? undefined : 16,
        zIndex: inline ? undefined : 'var(--lk-z-toast)',
        boxSizing: 'border-box',
        minWidth: inline ? undefined : 'min(260px, calc(100vw - 32px))',
        maxWidth: inline ? '100%' : 'min(420px, calc(100vw - 32px))',
        padding: '10px 12px',
        border: `1px solid color-mix(in oklab, ${currentTone.border} 42%, var(--lk-border))`,
        borderRadius: 'var(--lk-r-md)',
        background: currentTone.bg,
        color: currentTone.fg,
        boxShadow: 'var(--lk-sh-pop)',
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? 'translateY(0)' : 'translateY(6px)',
        transition: 'opacity 180ms ease, transform 180ms ease',
        overflow: 'hidden',
      }}
      role={role}
      aria-live={ariaLive}
    >
      <Inline gap={8} align="start" style={{ minWidth: 0 }}>
        <span style={{ display: 'grid', minWidth: 18, height: 24, placeItems: 'center' }} aria-hidden="true">
          <Icon name={currentTone.icon} size="sm" />
        </span>
        <span style={{ minWidth: 0, paddingBlock: 4, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{message}</span>
        <button
          type="button"
          onClick={dismiss}
          aria-label={closeLabel}
          style={{
            marginLeft: 'auto',
            minWidth: 24,
            width: 24,
            height: 24,
            border: 0,
            borderRadius: 'var(--lk-r-sm)',
            background: 'transparent',
            color: 'inherit',
            display: 'grid',
            placeItems: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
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
