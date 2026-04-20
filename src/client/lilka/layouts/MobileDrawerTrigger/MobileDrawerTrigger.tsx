import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';

/**
 * MobileDrawerTrigger — Wave 3 · Agent K.
 *
 * At viewports <= 900px the primary feature sidebars (Console nav, chat list,
 * project explorer, inspector, agents rail, cowork places) are hidden by
 * `globals.css`. This component renders a fixed hamburger button that toggles
 * `document.body.dataset.drawerOpen`. CSS reopens the current feature sidebar
 * as a fixed drawer while that flag is set.
 *
 * Visibility is gated by CSS media queries, not JS, so there is no hydration
 * flicker. The backdrop closes on click, Escape closes via a global listener,
 * and any route change clears the open state automatically.
 */
export function MobileDrawerTrigger() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((prev) => !prev), []);

  // Mirror state onto <body> so pure CSS selectors can restore the sidebar
  // without needing to reach into feature trees.
  useEffect(() => {
    const { body } = document;
    if (open) {
      body.dataset.drawerOpen = 'true';
    } else {
      delete body.dataset.drawerOpen;
    }
    return () => {
      delete body.dataset.drawerOpen;
    };
  }, [open]);

  // Close on route change (covers "clicar em um item que navega").
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname is the trigger, setOpen is stable.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Escape closes.
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open]);

  const backdrop = open
    ? createPortal(
        <div
          role="button"
          tabIndex={-1}
          aria-label="Fechar menu lateral"
          className="lk-mobile-backdrop"
          onClick={close}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              close();
            }
          }}
        />,
        document.body,
      )
    : null;

  return (
    <>
      <button
        type="button"
        className="lk-mobile-trigger"
        aria-label={open ? 'Fechar menu lateral' : 'Abrir menu lateral'}
        aria-expanded={open}
        onClick={toggle}
      >
        <Icon name="Menu" size="lg" />
      </button>
      {backdrop}
    </>
  );
}
