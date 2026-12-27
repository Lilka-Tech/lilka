import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Toast, type ToastAction } from './Toast';
import styles from './Toast.module.css';

export type ToastType = 'error' | 'success' | 'info';

export interface ToastOptions {
  duration?: number;
  action?: ToastAction;
}

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  duration: number;
  action?: ToastAction;
}

export interface ToastApi {
  show: (message: string, type?: ToastType, durationOrOptions?: number | ToastOptions) => void;
  error: (message: string, durationOrOptions?: number | ToastOptions) => void;
  success: (message: string, durationOrOptions?: number | ToastOptions) => void;
  info: (message: string, durationOrOptions?: number | ToastOptions) => void;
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

  const show = useCallback((message: string, type: ToastType = 'info', durationOrOptions?: number | ToastOptions) => {
    const id = nextId.current++;
    const duration = typeof durationOrOptions === 'number' ? durationOrOptions : (durationOrOptions?.duration ?? 5000);
    const action = typeof durationOrOptions === 'object' ? durationOrOptions?.action : undefined;
    setToasts((current) => [...current, { id, message, type, duration, action }]);
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      error: (message, durationOrOptions) => show(message, 'error', durationOrOptions),
      success: (message, durationOrOptions) => show(message, 'success', durationOrOptions),
      info: (message, durationOrOptions) => show(message, 'info', durationOrOptions),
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
            <Toast inline message={toast.message} type={toast.type} duration={toast.duration} action={toast.action} onClose={() => dismiss(toast.id)} />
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

export function useOptionalAppToast(): ToastApi | null {
  return useContext(ToastContext);
}
