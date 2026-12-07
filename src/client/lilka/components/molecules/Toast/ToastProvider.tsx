import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Toast } from './Toast';
import styles from './Toast.module.css';

export type ToastType = 'error' | 'success' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  duration: number;
}

export interface ToastApi {
  show: (message: string, type?: ToastType, duration?: number) => void;
  error: (message: string, duration?: number) => void;
  success: (message: string, duration?: number) => void;
  info: (message: string, duration?: number) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/**
 * App-wide toast host. Mount once; notifications survive navigation and stack
 * instead of each page owning a private toast slot.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback((message: string, type: ToastType = 'info', duration = 5000) => {
    const id = nextId.current++;
    setToasts((current) => [...current, { id, message, type, duration }]);
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      error: (message, duration) => show(message, 'error', duration),
      success: (message, duration) => show(message, 'success', duration),
      info: (message, duration) => show(message, 'info', duration),
      dismiss,
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.viewport} aria-live="polite" aria-relevant="additions">
        {toasts.map((toast) => (
          <div key={toast.id} className={styles.toastSlot}>
            <Toast inline message={toast.message} type={toast.type} duration={toast.duration} onClose={() => dismiss(toast.id)} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useAppToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useAppToast must be used within ToastProvider');
  return context;
}
