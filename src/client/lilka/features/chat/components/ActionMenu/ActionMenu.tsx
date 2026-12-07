import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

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
}

const MENU_BACKDROP_Z_INDEX: CSSProperties['zIndex'] = 'var(--lk-z-dropdown)';
const MENU_PANEL_Z_INDEX: CSSProperties['zIndex'] = 'var(--lk-z-dropdown)';

const menuStyle: CSSProperties = {
  position: 'fixed',
  background: 'var(--lk-bg-2-solid)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-3)',
  padding: 4,
  zIndex: MENU_PANEL_Z_INDEX,
  overflowY: 'auto',
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  minHeight: 40,
  padding: '8px 10px',
  border: 0,
  background: 'transparent',
  textAlign: 'left',
  fontSize: 12.5,
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  borderRadius: 6,
  fontFamily: 'inherit',
  minWidth: 0,
  overflowWrap: 'anywhere',
};

const dangerItemStyle: CSSProperties = {
  ...itemStyle,
  color: 'var(--lk-danger, #c53030)',
};

const disabledItemStyle: CSSProperties = {
  ...itemStyle,
  cursor: 'default',
  color: 'var(--lk-fg-3)',
};

const separatorStyle: CSSProperties = {
  height: 1,
  margin: '4px 2px',
  background: 'var(--lk-border)',
};

export function ActionMenu<Action extends string>({
  trigger,
  items,
  onAction,
  minWidth = 180,
  ariaLabel = uiText('chat.actions.menu.88eb04'),
}: ActionMenuProps<Action>) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const initialFocusSet = useRef(false);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const focusTrigger = useCallback(() => {
    wrapperRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);

  const closeMenu = useCallback(
    (restoreFocus = true) => {
      setOpen(false);
      if (restoreFocus) requestAnimationFrame(focusTrigger);
    },
    [focusTrigger],
  );

  const focusMenuItem = useCallback((index: number) => {
    const enabledItems = itemRefs.current.filter((item): item is HTMLButtonElement => Boolean(item && !item.disabled));
    if (enabledItems.length === 0) return;
    const nextIndex = (index + enabledItems.length) % enabledItems.length;
    enabledItems[nextIndex]?.focus();
  }, []);

  const updateFloatingStyle = useCallback(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const rect = wrapper.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const edgePadding = 8;
    const gap = 6;
    const estimatedHeight = items.reduce((height, item) => height + (item.separatorBefore ? 9 : 0) + (item.description ? 64 : 40), 8);
    const maxHeight = viewportHeight - edgePadding * 2;
    const panelHeight = Math.min(estimatedHeight, maxHeight);
    const width = Math.min(Math.max(minWidth, rect.width), viewportWidth - edgePadding * 2);
    const left = Math.min(Math.max(edgePadding, rect.right - width), Math.max(edgePadding, viewportWidth - width - edgePadding));
    const spaceBelow = viewportHeight - rect.bottom - edgePadding;
    const spaceAbove = rect.top - edgePadding;
    const placeAbove = spaceBelow < panelHeight && spaceAbove > spaceBelow;
    const top = placeAbove
      ? Math.max(edgePadding, rect.top - gap - panelHeight)
      : Math.min(rect.bottom + gap, Math.max(edgePadding, viewportHeight - panelHeight - edgePadding));

    setFloatingStyle({ top, left, minWidth: width, maxWidth: viewportWidth - edgePadding * 2, maxHeight });
  }, [items, minWidth]);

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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeMenu();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closeMenu, open]);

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
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      {trigger(open, toggleMenu)}
      {open &&
        createPortal(
          <>
            <button
              type="button"
              aria-label={uiText('chat.close.030ba4', { value0: ariaLabel.toLowerCase() })}
              onClick={() => closeMenu()}
              style={{ position: 'fixed', inset: 0, zIndex: MENU_BACKDROP_Z_INDEX, border: 0, background: 'transparent', padding: 0, cursor: 'default' }}
            />
            <div
              role="menu"
              aria-label={ariaLabel}
              style={{ ...menuStyle, ...floatingStyle, visibility: floatingStyle ? 'visible' : 'hidden' }}
              onKeyDown={handleMenuKeyDown}
            >
              {items.map((item, index) => (
                <span key={item.action} role="none">
                  {item.separatorBefore && <hr style={separatorStyle} />}
                  <button
                    ref={(element) => {
                      itemRefs.current[index] = element;
                    }}
                    type="button"
                    role="menuitem"
                    aria-label={item.label}
                    aria-describedby={item.description ? `${menuId}-description-${index}` : undefined}
                    style={item.disabled ? disabledItemStyle : item.danger ? dangerItemStyle : itemStyle}
                    disabled={item.disabled}
                    onClick={() => handleAction(item.action)}
                  >
                    {item.icon}
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere', display: 'grid', gap: 2 }}>
                      <span>{item.label}</span>
                      {item.description ? (
                        <Text id={`${menuId}-description-${index}`} as="span" weight={400} tone="muted" style={{ fontSize: 10.5 }}>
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
