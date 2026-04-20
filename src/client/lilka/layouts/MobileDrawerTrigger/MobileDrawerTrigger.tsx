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

  // Click inside the open drawer on a navigable item closes it even when the
  // route stays identical (e.g. tapping the already-active conversation) or
  // when the target handler runs `preventDefault` and swallows the pathname
  // change. We only react to clicks inside an `aside[aria-label]` — the CSS
  // list of known sidebars — and only when the target is an actual link/
  // button. The hamburger trigger itself is excluded so opening doesn't
  // immediately close.
  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.lk-mobile-trigger')) return;
      const aside = target.closest('aside[aria-label]');
      if (!aside) return;
      const navigable = target.closest('a, button, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="option"]');
      if (!navigable) return;
      setOpen(false);
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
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
