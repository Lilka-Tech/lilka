import type { KeyboardEvent } from 'react';

/**
 * Roving focus helpers for menus and tab strips. The container handles the
 * arrow keys so every item does not need its own listener.
 */

const ITEM_SELECTOR = '[role^="menuitem"], [role="option"], [role="tab"], button:not([disabled]), a[href]';

function visibleItems(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(ITEM_SELECTOR)].filter(
    (item) => !item.hasAttribute('disabled') && item.getAttribute('aria-disabled') !== 'true' && item.getClientRects().length > 0,
  );
}

/** Moves focus to the first item after the container is mounted. */
export function focusFirstMenuItem(container: HTMLElement | null | undefined): void {
  if (!container) return;
  const schedule =
    typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (callback: () => void) => setTimeout(callback, 0);
  schedule(() => visibleItems(container)[0]?.focus());
}

/** Arrow/Home/End navigation for a `role="menu"` or `role="tablist"` container. */
export function rovingFocusOnKeyDown(event: KeyboardEvent<HTMLElement>, options: { horizontal?: boolean } = {}): void {
  const { key } = event;
  const horizontal = options.horizontal === true;
  const forward = horizontal ? key === 'ArrowRight' : key === 'ArrowDown';
  const backward = horizontal ? key === 'ArrowLeft' : key === 'ArrowUp';
  if (!forward && !backward && key !== 'Home' && key !== 'End') return;
  const items = visibleItems(event.currentTarget);
  if (!items.length) return;
  event.preventDefault();
  const index = items.indexOf(document.activeElement as HTMLElement);
  const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1 : index < 0 ? 0 : (index + (forward ? 1 : -1) + items.length) % items.length;
  items[next].focus();
}
