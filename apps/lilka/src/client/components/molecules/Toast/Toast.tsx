import type React from 'react';
import { useEffect, useState } from 'react';

export interface ToastProps {
  message: string;
  type?: 'error' | 'success' | 'info';
  duration?: number;
  onClose: () => void;
}

export const Toast: React.FC<ToastProps> = ({
  message,
  type = 'info',
  duration = 5000,
  onClose,
}) => {
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsVisible(false);
      setTimeout(onClose, 300);
    }, duration);

    return () => clearTimeout(timer);
  }, [duration, onClose]);

  const typeStyles = {
    error: 'bg-red-600 border-red-400',
    success: 'bg-green-600 border-green-400',
    info: 'bg-blue-600 border-blue-400',
  };

  const icon = {
    error: '✕',
    success: '✓',
    info: 'ℹ',
  };

  return (
    <div
      className={`
        fixed bottom-4 right-4 z-50
        ${typeStyles[type]}
        text-white px-4 py-3 rounded-lg
        border shadow-lg
        transition-all duration-300 ease-in-out
        ${isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}
      `}
      role="alert"
    >
      <div className="flex items-center gap-2">
        <span>{icon[type]}</span>
        <span>{message}</span>
        <button
          type="button"
          onClick={() => {
            setIsVisible(false);
            setTimeout(onClose, 300);
          }}
          className="ml-2 text-white/80 hover:text-white"
        >
          ✕
        </button>
      </div>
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
