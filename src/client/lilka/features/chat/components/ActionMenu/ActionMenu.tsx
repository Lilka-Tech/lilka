import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ActionMenu.module.css';

export type ActionMenuItem<Action extends string> = {
  action: Action;
  label: string;
  description?: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
};

export interface ActionMenuProps<Action extends string> {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  items: ActionMenuItem<Action>[];
  onAction: (action: Action) => void;
  minWidth?: number;
  ariaLabel?: string;
  externalOpen?: boolean;
  externalAnchorPoint?: { x: number; y: number } | null;
  onOpenChange?: (open: boolean) => void;
}

export function ActionMenu<Action extends string>({
  trigger,
  items,
  onAction,
  minWidth = 180,
  ariaLabel = uiText('chat.actions.menu.88eb04'),
  externalOpen,
  externalAnchorPoint,
  onOpenChange,
}: ActionMenuProps<Action>) {
  const menuId = useId();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean | ((current: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(open) : next;
      if (externalOpen === undefined) setInternalOpen(resolved);
      onOpenChange?.(resolved);
    },
    [externalOpen, onOpenChange, open],
  );
  const wrapperRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const initialFocusSet = useRef(false);
  const [floatingStyle, setFloatingStyle] = useState<{
    top: number;
    left: number;
    minWidth: number;
    maxWidth: number;
    maxHeight: number;
  } | null>(null);

  const focusTrigger = useCallback(() => {
    wrapperRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);

  const closeMenu = useCallback(
    (restoreFocus = true) => {
      setOpen(false);
      if (restoreFocus) requestAnimationFrame(focusTrigger);
    },
    [focusTrigger, setOpen],
  );

  const focusMenuItem = useCallback((index: number) => {
    const enabledItems = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item && !item.disabled));
    if (enabledItems.length === 0) return;
    const nextIndex = (index + enabledItems.length) % enabledItems.length;
    enabledItems[nextIndex]?.focus();
  }, []);

  const updateFloatingStyle = useCallback(() => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const edgePadding = 8;
    const gap = 6;
    const estimatedHeight = items.reduce((height, item) => height + (item.separatorBefore ? 9 : 0) + (item.description ? 64 : 40), 8);
    const maxHeight = viewportHeight - edgePadding * 2;
    const panelHeight = Math.min(estimatedHeight, maxHeight);

    if (externalAnchorPoint) {
      const width = Math.min(minWidth, viewportWidth - edgePadding * 2);
      const left = Math.min(Math.max(edgePadding, externalAnchorPoint.x), Math.max(edgePadding, viewportWidth - width - edgePadding));
      const spaceBelow = viewportHeight - externalAnchorPoint.y - edgePadding;
      const spaceAbove = externalAnchorPoint.y - edgePadding;
      const placeAbove = spaceBelow < panelHeight && spaceAbove > spaceBelow;
      const top = placeAbove
        ? Math.max(edgePadding, externalAnchorPoint.y - panelHeight)
        : Math.min(externalAnchorPoint.y, Math.max(edgePadding, viewportHeight - panelHeight - edgePadding));
      setFloatingStyle({
        top,
        left,
        minWidth: width,
        maxWidth: viewportWidth - edgePadding * 2,
        maxHeight,
      });
      return;
    }

    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const rect = wrapper.getBoundingClientRect();
    const width = Math.min(Math.max(minWidth, rect.width), viewportWidth - edgePadding * 2);
    const left = Math.min(Math.max(edgePadding, rect.right - width), Math.max(edgePadding, viewportWidth - width - edgePadding));
    const spaceBelow = viewportHeight - rect.bottom - edgePadding;
    const spaceAbove = rect.top - edgePadding;
    const placeAbove = spaceBelow < panelHeight && spaceAbove > spaceBelow;
    const top = placeAbove
      ? Math.max(edgePadding, rect.top - gap - panelHeight)
      : Math.min(rect.bottom + gap, Math.max(edgePadding, viewportHeight - panelHeight - edgePadding));

    setFloatingStyle({
      top,
      left,
      minWidth: width,
      maxWidth: viewportWidth - edgePadding * 2,
      maxHeight,
    });
  }, [externalAnchorPoint, items, minWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setFloatingStyle(null);
      return;
    }

    updateFloatingStyle();
    window.addEventListener('resize', updateFloatingStyle);
    window.addEventListener('scroll', updateFloatingStyle, true);
    return () => {
      window.removeEventListener('resize', updateFloatingStyle);
      window.removeEventListener('scroll', updateFloatingStyle, true);
    };
  }, [open, updateFloatingStyle]);

  useEffect(() => {
    if (!open) return;
    const eventName = 'lilka:action-menu-open';
    window.dispatchEvent(new window.CustomEvent(eventName, { detail: menuId }));
    const onAnotherMenuOpen = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== menuId) {
        closeMenu(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeMenu();
    };
    window.addEventListener(eventName, onAnotherMenuOpen);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(eventName, onAnotherMenuOpen);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [closeMenu, menuId, open]);

  useLayoutEffect(() => {
    if (!open) {
      initialFocusSet.current = false;
      return;
    }
    if (!floatingStyle || initialFocusSet.current) return;
    initialFocusSet.current = true;
    focusMenuItem(0);
  }, [floatingStyle, focusMenuItem, open]);

  const handleAction = (action: Action) => {
    closeMenu();
    onAction(action);
  };

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabledItems = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item && !item.disabled));
    const currentIndex = enabledItems.indexOf(document.activeElement as HTMLButtonElement);

    if (event.key === 'Escape') {
      event.stopPropagation();
      closeMenu();
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusMenuItem(currentIndex + 1);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusMenuItem(currentIndex - 1);
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      focusMenuItem(0);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      focusMenuItem(enabledItems.length - 1);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      enabledItems[currentIndex]?.click();
    }
  };

  const toggleMenu = () => {
    setOpen((current) => {
      if (current) requestAnimationFrame(focusTrigger);
      return !current;
    });
  };

  return (
    <div ref={wrapperRef} className={styles.wrapper}>
      {trigger(open, toggleMenu)}
      {open &&
        createPortal(
          <>
            <button
              type="button"
              aria-label={uiText('chat.close.030ba4', {
                value0: ariaLabel.toLowerCase(),
              })}
              onClick={() => closeMenu()}
              onContextMenu={(event) => {
                event.preventDefault();
                closeMenu(false);
              }}
              className={styles.backdrop}
            />
            <div
              role="menu"
              aria-label={ariaLabel}
              className={styles.menu}
              style={{
                ...floatingStyle,
                visibility: floatingStyle ? 'visible' : 'hidden',
              }}
              onKeyDown={handleMenuKeyDown}
            >
              {items.map((item, index) => (
                <span key={item.action} role="none">
                  {item.separatorBefore && <hr className={styles.separator} />}
                  <button
                    ref={(element) => {
                      itemRefs.current[index] = element;
                    }}
                    type="button"
                    role="menuitem"
                    aria-label={item.label}
                    aria-describedby={item.description ? `${menuId}-description-${index}` : undefined}
                    className={`${styles.item}${item.disabled ? ` ${styles.disabledItem}` : item.danger ? ` ${styles.dangerItem}` : ''}`}
                    disabled={item.disabled}
                    onClick={() => handleAction(item.action)}
                  >
                    {item.icon}
                    <span className={styles.itemContent}>
                      <span>{item.label}</span>
                      {item.description ? (
                        <Text id={`${menuId}-description-${index}`} as="span" size={10} weight={400} tone="muted">
                          {item.description}
                        </Text>
                      ) : null}
                    </span>
                  </button>
                </span>
              ))}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
