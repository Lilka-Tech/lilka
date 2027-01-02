import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ModelListItem } from '@/client/lilka/features/console/modelPresentation';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ModelRowActionMenu.module.css';

const MENU_MIN_WIDTH = 176;
const MENU_ESTIMATED_HEIGHT = 136;
const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 4;

type MenuPosition = {
  top: number;
  left: number;
};

export function ModelRowActionMenu({
  model,
  isOpen,
  onOpenChange,
  onEdit,
  onCopyId,
  onDelete,
}: {
  model: ModelListItem;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: () => void;
  onCopyId: () => void;
  onDelete: () => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusFirstOnOpenRef = useRef(false);
  const [position, setPosition] = useState<MenuPosition>({ top: 0, left: 0 });

  const closeMenu = useCallback(
    (restoreFocus: boolean) => {
      onOpenChange(false);
      if (restoreFocus) {
        triggerRef.current?.focus();
      }
    },
    [onOpenChange],
  );

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const measuredWidth = menuRef.current?.offsetWidth ?? MENU_MIN_WIDTH;
    const measuredHeight = menuRef.current?.offsetHeight ?? MENU_ESTIMATED_HEIGHT;
    const viewportWidth = window.innerWidth || 1280;
    const viewportHeight = window.innerHeight || 800;

    const spaceBelow = viewportHeight - rect.bottom;
    const openUpward = spaceBelow < measuredHeight + TRIGGER_GAP + VIEWPORT_MARGIN && rect.top > measuredHeight + TRIGGER_GAP + VIEWPORT_MARGIN;
    const rawTop = openUpward ? rect.top - measuredHeight - TRIGGER_GAP : rect.bottom + TRIGGER_GAP;
    const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - measuredHeight - VIEWPORT_MARGIN);
    const top = Math.min(Math.max(VIEWPORT_MARGIN, rawTop), maxTop);

    const rawLeft = rect.right - measuredWidth;
    const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - measuredWidth - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rawLeft), maxLeft);
    setPosition({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    computePosition();
    if (focusFirstOnOpenRef.current) {
      focusFirstOnOpenRef.current = false;
      const firstItem = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
      firstItem?.focus();
    }
  }, [computePosition, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      onOpenChange(false);
    };
    const handleViewportChange = () => {
      onOpenChange(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleEscape, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [closeMenu, isOpen, onOpenChange]);

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusFirstOnOpenRef.current = true;
      onOpenChange(true);
      return;
    }
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closeMenu(true);
    }
  };

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    if (items.length === 0) return;

    if (event.key === 'Tab') {
      onOpenChange(false);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      items.at(-1)?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

    event.preventDefault();
    const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = activeIndex < 0 ? 0 : (activeIndex + delta + items.length) % items.length;
    items[nextIndex]?.focus();
  };

  return (
    <div className={styles.wrap}>
      <button
        ref={triggerRef}
        type="button"
        className={isOpen ? `${styles.trigger} ${styles.triggerOpen}` : styles.trigger}
        aria-label={uiText('models.catalog.rowActionsAria', { value0: model.name })}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={(event) => {
          event.stopPropagation();
          onOpenChange(!isOpen);
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <Icon name="Dots" size="sm" aria-hidden="true" />
      </button>

      {isOpen ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={uiText('models.catalog.rowActionsAria', { value0: model.name })}
          className={styles.menu}
          style={{ top: `${position.top}px`, left: `${position.left}px` }}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={handleMenuKeyDown}
        >
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => {
              onOpenChange(false);
              onEdit();
            }}
          >
            <Icon name="Pencil" size="sm" aria-hidden="true" />
            <span>{uiText('models.catalog.action.edit')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => {
              onOpenChange(false);
              onCopyId();
            }}
          >
            <Icon name="Copy" size="sm" aria-hidden="true" />
            <span>{uiText('models.catalog.action.copyId')}</span>
          </button>
          <hr className={styles.separator} />
          <button
            type="button"
            role="menuitem"
            className={`${styles.item} ${styles.itemDanger}`}
            onClick={() => {
              onOpenChange(false);
              onDelete();
            }}
          >
            <Icon name="Trash" size="sm" aria-hidden="true" />
            <span>{uiText('console.delete.model.fb0d01')}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
