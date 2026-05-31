import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';

type DrawerTarget = 'workspace' | null;

function getDrawerTarget(pathname: string): DrawerTarget {
  if (
    pathname.startsWith('/scout') ||
    pathname.startsWith('/forge') ||
    pathname.startsWith('/cowork') ||
    pathname.startsWith('/vault') ||
    pathname.startsWith('/logs') ||
    pathname.startsWith('/agents') ||
    pathname.startsWith('/agencies') ||
    pathname.startsWith('/projects') ||
    pathname.startsWith('/studio') ||
    pathname.startsWith('/chat') ||
    pathname.startsWith('/code') ||
    pathname.startsWith('/console')
  )
    return 'workspace';
  return null;
}

/**
 * MobileDrawerTrigger — Wave 3 · Agent K.
 *
 * At viewports <= 900px the unified workspace sidebar is hidden by
 * `globals.css`. This component renders a fixed hamburger button that toggles
 * `document.body.dataset.drawerOpen`. CSS reopens the current sidebar as a
 * fixed drawer while that flag is set.
 *
 * Visibility is gated by CSS media queries, not JS, so there is no hydration
 * flicker. The backdrop closes on click, Escape closes via a global listener,
 * and any route change clears the open state automatically.
 */
export function MobileDrawerTrigger() {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<DrawerTarget>(null);
  const { setSidebarCollapsed } = useWorkspaceChrome();
  const { pathname } = useLocation();

  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => {
    const nextTarget = getDrawerTarget(pathname);
    if (!nextTarget) return;
    if (nextTarget === 'workspace') setSidebarCollapsed(false);
    setTarget(nextTarget);
    setOpen((prev) => !prev);
  }, [pathname, setSidebarCollapsed]);

  // Mirror state onto <body> so pure CSS selectors can restore the sidebar
  // without needing to reach into feature trees.
  useEffect(() => {
    const { body } = document;
    if (open) {
      body.dataset.drawerOpen = 'true';
      if (target) body.dataset.drawerTarget = target;
    } else {
      delete body.dataset.drawerOpen;
      delete body.dataset.drawerTarget;
    }
    return () => {
      delete body.dataset.drawerOpen;
      delete body.dataset.drawerTarget;
    };
  }, [open, target]);

  // Close on route change (covers "clicar em um item que navega").
  useEffect(() => {
    setOpen(false);
    setTarget(getDrawerTarget(pathname));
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
  // change. We only react to clicks inside an `aside[aria-label]` and only
  // when the target is an actual link/button. The hamburger trigger itself is
  // excluded so opening doesn't immediately close.
  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.lk-mobile-trigger')) return;
      if (target.closest('[data-keep-drawer-open="true"]')) return;
      const aside = target.closest('aside[aria-label]');
      if (!aside) return;
      const navigable = target.closest('a, button, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="option"]');
      if (!navigable) return;
      const modeButton = target.closest('[aria-keyshortcuts]');
      if (modeButton) return;
      window.setTimeout(() => setOpen(false), 0);
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, [open]);

  const activeTarget = target ?? getDrawerTarget(pathname);

  const backdrop = open
    ? createPortal(<button type="button" aria-label="Fechar menu lateral" className="lk-mobile-backdrop" onClick={close} />, document.body)
    : null;
  const triggerStyle = !activeTarget ? { display: 'none' } : open ? { left: 'calc(min(280px, 85vw) + 8px)', top: 8, transform: 'none' } : undefined;

  return (
    <>
      <button
        type="button"
        className="lk-mobile-trigger"
        aria-label={open ? 'Fechar menu lateral' : 'Abrir menu lateral'}
        aria-expanded={open}
        disabled={!activeTarget}
        onClick={toggle}
        style={triggerStyle}
      >
        <Icon name="Menu" size="lg" />
      </button>
      {backdrop}
    </>
  );
}
