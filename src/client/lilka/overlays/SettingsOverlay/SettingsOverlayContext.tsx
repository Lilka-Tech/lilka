import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { SettingsOverlay } from './SettingsOverlay';

export interface SettingsOverlayContextValue {
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

const SettingsOverlayContext = createContext<SettingsOverlayContextValue | null>(null);

const SETTINGS_EVENT = 'lilka:openSettings';

function isModifier(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

export function SettingsOverlayProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    const keyListener = (event: KeyboardEvent) => {
      if (isModifier(event) && event.key === ',') {
        event.preventDefault();
        setIsOpen(true);
        return;
      }
      if (event.key === 'Escape') setIsOpen(false);
    };
    const eventListener = () => setIsOpen(true);
    window.addEventListener('keydown', keyListener);
    window.addEventListener(SETTINGS_EVENT, eventListener);
    return () => {
      window.removeEventListener('keydown', keyListener);
      window.removeEventListener(SETTINGS_EVENT, eventListener);
    };
  }, []);

  const value = useMemo<SettingsOverlayContextValue>(() => ({ isOpen, open, close }), [isOpen, open, close]);

  return (
    <SettingsOverlayContext.Provider value={value}>
      {children}
      {isOpen ? <SettingsOverlay onClose={close} /> : null}
    </SettingsOverlayContext.Provider>
  );
}

export function useSettingsOverlay(): SettingsOverlayContextValue {
  const ctx = useContext(SettingsOverlayContext);
  if (!ctx) throw new Error('useSettingsOverlay must be used within SettingsOverlayProvider');
  return ctx;
}
