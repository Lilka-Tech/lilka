import { useEffect } from 'react';
import { WORK_NEW_AGENCY_TASK_EVENT, WORK_NEW_BLANK_EDITOR_EVENT, WORK_NEW_CHAT_EVENT, WORK_NEW_TERMINAL_EVENT } from '@/client/lilka/lib/events';

export type WorkFocusSurface = 'terminal' | 'files' | 'chat' | 'agency';

function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
}

function isPrimaryModifier(event: KeyboardEvent): boolean {
  const isMac = isMacPlatform();
  return isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

function isCtrlTShortcutBlocked(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return !!target.closest('[role="dialog"], [aria-modal="true"]');
}

export function resolveWorkSurfaceFromFocus(): WorkFocusSurface | null {
  const active = document.activeElement;
  if (!(active instanceof Element)) return null;
  const host = active.closest('[data-work-surface]');
  const value = host?.getAttribute('data-work-surface');
  if (value === 'terminal' || value === 'files' || value === 'chat' || value === 'agency') return value;
  return null;
}

const SURFACE_EVENT: Record<WorkFocusSurface, string> = {
  terminal: WORK_NEW_TERMINAL_EVENT,
  files: WORK_NEW_BLANK_EDITOR_EVENT,
  chat: WORK_NEW_CHAT_EVENT,
  agency: WORK_NEW_AGENCY_TASK_EVENT,
};

export function useWorkCtrlTShortcut(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;

    const handler = (event: KeyboardEvent) => {
      if (!isPrimaryModifier(event) || event.altKey || event.shiftKey) return;
      if (isCtrlTShortcutBlocked(event.target)) return;

      const surface = resolveWorkSurfaceFromFocus();
      if (!surface) return;

      const key = event.key.toLowerCase();
      if (key === 'n' && surface === 'chat') {
        event.preventDefault();
        event.stopImmediatePropagation();
        window.dispatchEvent(new CustomEvent(WORK_NEW_CHAT_EVENT));
        return;
      }
      if (key !== 't') return;

      event.preventDefault();
      event.stopImmediatePropagation();
      window.dispatchEvent(new CustomEvent(SURFACE_EVENT[surface]));
    };

    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [enabled]);
}
