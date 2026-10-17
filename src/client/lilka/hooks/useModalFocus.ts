import { useEffect, useRef } from 'react';

const stack: HTMLElement[] = [];
const selector = 'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Shared keyboard ownership for the topmost modal, including portalled dialogs. */
export function useModalFocus(open: boolean, onClose: () => void, pending = false) {
  const ref = useRef<HTMLDivElement | null>(null);
  const previouslyOpen = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const menuOpener = useRef<HTMLElement | null>(null);
  if (open && !previouslyOpen.current)
    opener.current = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (open && !previouslyOpen.current) {
    const label = opener.current?.closest('[role="menu"]')?.getAttribute('aria-label');
    menuOpener.current = label
      ? ([...document.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]')].find((element) => element.getAttribute('aria-label') === label) ?? null)
      : null;
  }
  previouslyOpen.current = open;
  const close = useRef(onClose);
  close.current = onClose;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previous = opener.current;
    stack.push(dialog);
    const controls = () =>
      [...dialog.querySelectorAll<HTMLElement>(selector)].filter(
        (element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length > 0,
      );
    const focus = () => (controls()[0] ?? dialog).focus();
    const frame = requestAnimationFrame(focus);
    const keydown = (event: KeyboardEvent) => {
      if (stack.at(-1) !== dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!pendingRef.current) close.current();
      }
      if (event.key === 'Tab') {
        const elements = controls();
        const current = elements.indexOf(document.activeElement as HTMLElement);
        if (!elements.length || current < 0 || (!event.shiftKey && current === elements.length - 1) || (event.shiftKey && current === 0)) {
          event.preventDefault();
          (event.shiftKey ? (elements.at(-1) ?? dialog) : (elements[0] ?? dialog)).focus();
        }
      }
    };
    const focusin = (event: FocusEvent) => {
      if (stack.at(-1) === dialog && !dialog.contains(event.target as Node)) focus();
    };
    document.addEventListener('keydown', keydown, true);
    document.addEventListener('focusin', focusin, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', keydown, true);
      document.removeEventListener('focusin', focusin, true);
      const index = stack.indexOf(dialog);
      if (index >= 0) stack.splice(index, 1);
      if (previous?.isConnected) previous.focus();
      else if (menuOpener.current?.isConnected) menuOpener.current.focus();
    };
  }, [open]);
  return ref;
}
