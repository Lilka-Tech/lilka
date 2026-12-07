import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './DrawerShell.module.css';

export interface DrawerShellProps {
  title: string;
  icon: IconName;
  ariaLabel: string;
  closeBackdropLabel: string;
  onClose: () => void;
  actions?: ReactNode;
  children: ReactNode;
}

export function DrawerShell({ title, icon, ariaLabel, closeBackdropLabel, onClose, actions, children }: DrawerShellProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    return () => previouslyFocused?.focus();
  }, []);

  return (
    <div className={styles.backdrop}>
      <button type="button" aria-label={closeBackdropLabel} onClick={onClose} className={styles.backdropButton} />
      <div ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label={ariaLabel} aria-labelledby={titleId} tabIndex={-1}>
        <div className={styles.header}>
          <Icon name={icon} size="sm" />
          <Text id={titleId} as="div" size={13} weight={600} className={styles.title}>
            {title}
          </Text>
          <div className={styles.spacer} />
          {actions}
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            leftIcon={<Icon name="X" size="sm" />}
            onClick={onClose}
            aria-label={uiText('chat.close.030ba4', { value0: title.toLowerCase() })}
          />
        </div>
        {children}
      </div>
    </div>
  );
}
