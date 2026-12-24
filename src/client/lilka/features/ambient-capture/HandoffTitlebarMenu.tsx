import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { personalSettingsPath } from '@/client/lilka/features/settings/settings-navigation';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import styles from './HandoffTitlebarMenu.module.css';

interface TitlebarActionSpec {
  readonly id: 'transcribe' | 'handoff' | 'annotate';
  readonly label: string;
  readonly icon: IconName;
  readonly active: boolean;
  readonly shortcut: string | null;
  readonly startAction: string;
  readonly stopAction: string;
}

function useLiveAmbientMode(): string {
  const [mode, setMode] = useState('idle');

  useEffect(() => {
    const ambient = getElectronAPI()?.ambient;
    if (!ambient) return;
    void ambient.getState().then((initial) => {
      if (initial?.mode) setMode(initial.mode);
    });
    return ambient.onFloatingState((next) => {
      if (next?.mode) setMode(next.mode);
    });
  }, []);

  return mode;
}

function TitlebarActionRow({ item, onSelect }: { item: TitlebarActionSpec; onSelect: (item: TitlebarActionSpec) => void }) {
  const iconClass = item.active
    ? item.id === 'handoff'
      ? `${styles.itemIcon} ${styles.itemIconActive}`
      : `${styles.itemIcon} ${styles.itemIconRecording}`
    : styles.itemIcon;

  return (
    <button
      type="button"
      role="menuitem"
      data-testid={`handoff-titlebar-item-${item.id}`}
      className={item.active ? `${styles.menuItem} ${styles.menuItemActive}` : styles.menuItem}
      onClick={() => onSelect(item)}
    >
      <span className={styles.itemLeft}>
        <Icon name={item.active ? 'Square' : item.icon} size="sm" className={iconClass} />
        <span>{item.label}</span>
      </span>
      {item.active ? (
        <span className={styles.statusPill}>{uiText('handoff.titlebar.stop')}</span>
      ) : item.shortcut ? (
        <span className={styles.kbd}>{item.shortcut}</span>
      ) : null}
    </button>
  );
}

export function HandoffTitlebarMenu() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const liveMode = useLiveAmbientMode();
  const configQuery = trpc.ambientCaptureRouter.getConfig.useQuery(undefined, { staleTime: 30_000 });
  const cfg = configQuery.data;

  const isDictating = liveMode === 'dictating';
  const isAnnotating = liveMode === 'annotating';
  const isHandoffActive = liveMode.startsWith('handoff_');
  const anyActive = isDictating || isAnnotating || isHandoffActive;

  const items: readonly TitlebarActionSpec[] = [
    {
      id: 'transcribe',
      label: uiText('handoff.titlebar.transcribe'),
      icon: 'Mic',
      active: isDictating,
      shortcut: cfg ? (cfg.dictationHotkey?.displayLabel ?? null) : '⌥ Space',
      startAction: 'dictation_start',
      stopAction: 'dictation_stop',
    },
    {
      id: 'handoff',
      label: uiText('handoff.titlebar.handoff'),
      icon: 'Zap',
      active: isHandoffActive,
      shortcut: cfg ? (cfg.handoff?.hotkey?.displayLabel ?? null) : '⌃ Space',
      startAction: 'handoff_start',
      stopAction: 'handoff_stop',
    },
    {
      id: 'annotate',
      label: uiText('handoff.titlebar.annotate'),
      icon: 'Pencil',
      active: isAnnotating,
      shortcut: cfg ? (cfg.annotateHotkey?.displayLabel ?? null) : '⌥⇧ A',
      startAction: 'annotate_start',
      stopAction: 'annotate_stop',
    },
  ];

  const toggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        setMenuPos({ top: rect.bottom + 6, left: Math.max(8, rect.right - 256) });
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) focusFirstMenuItem(menuRef.current);
  }, [open]);

  const handleSelectItem = (item: TitlebarActionSpec) => {
    setOpen(false);
    void getElectronAPI()?.ambient?.triggerAction(item.active ? item.stopAction : item.startAction);
  };

  const handleOpenSettings = () => {
    setOpen(false);
    navigate(personalSettingsPath('capture'));
  };

  const triggerLabel = uiText('handoff.titlebar.trigger');

  return (
    <div ref={wrapperRef} className={styles.wrapper}>
      <Tooltip label={triggerLabel}>
        <button
          ref={triggerRef}
          type="button"
          className={open ? `lk-electron-titlebar__item ${styles.triggerOpen}` : 'lk-electron-titlebar__item'}
          data-testid="titlebar-handoff-trigger"
          aria-label={triggerLabel}
          aria-haspopup="menu"
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle}
        >
          <Icon name="Zap" size="sm" className={styles.triggerIcon} />
          {anyActive ? <span className={isHandoffActive ? styles.activeDot : `${styles.activeDot} ${styles.activeDotRecording}`} aria-hidden="true" /> : null}
        </button>
      </Tooltip>

      {open && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              data-testid="titlebar-handoff-menu"
              className={styles.dropdownMenu}
              style={{ top: menuPos.top, left: menuPos.left }}
              aria-label={triggerLabel}
              onKeyDown={(event) => rovingFocusOnKeyDown(event)}
            >
              {items.map((item) => (
                <TitlebarActionRow key={item.id} item={item} onSelect={handleSelectItem} />
              ))}
              <hr className={styles.divider} />
              <button
                type="button"
                role="menuitem"
                data-testid="handoff-titlebar-settings"
                className={`${styles.menuItem} ${styles.footerItem}`}
                onClick={handleOpenSettings}
              >
                <span className={styles.itemLeft}>
                  <Icon name="Settings" size="sm" className={styles.itemIcon} />
                  <span>{uiText('handoff.titlebar.settings')}</span>
                </span>
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
