import type { ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ComposerAttachmentChip.module.css';

export interface ComposerAttachmentChipProps {
  icon?: IconName;
  title: string;
  subtitle?: string;
  monoTitle?: boolean;
  onOpen?: () => void;
  onRemove?: () => void;
  openAriaLabel?: string;
  removeAriaLabel?: string;
}

function AttachmentBody({ icon, title, subtitle, monoTitle }: Pick<ComposerAttachmentChipProps, 'icon' | 'title' | 'subtitle' | 'monoTitle'>): ReactNode {
  return (
    <>
      <span className={styles.iconWrap} aria-hidden="true">
        <Icon name={icon ?? 'File'} size="sm" />
      </span>
      <span className={styles.body}>
        <Text
          as="span"
          size={12}
          weight={500}
          tone="default"
          leading={1.35}
          className={styles.title}
          style={{ fontFamily: monoTitle ? 'var(--lk-ff-mono)' : undefined }}
        >
          {title}
        </Text>
        {subtitle ? <span className={styles.subtitle}>{subtitle}</span> : null}
      </span>
    </>
  );
}

export function ComposerAttachmentChip({
  icon = 'File',
  title,
  subtitle,
  monoTitle = false,
  onOpen,
  onRemove,
  openAriaLabel,
  removeAriaLabel,
}: ComposerAttachmentChipProps) {
  const tooltip = subtitle ? `${title} — ${subtitle}` : title;

  return (
    <span className={styles.chip} title={tooltip}>
      {onOpen ? (
        <button type="button" className={styles.openButton} onClick={onOpen} aria-label={openAriaLabel ?? title} title={tooltip}>
          <AttachmentBody icon={icon} title={title} subtitle={subtitle} monoTitle={monoTitle} />
        </button>
      ) : (
        <AttachmentBody icon={icon} title={title} subtitle={subtitle} monoTitle={monoTitle} />
      )}
      {onRemove ? (
        <button
          type="button"
          className={styles.removeButton}
          onClick={onRemove}
          aria-label={removeAriaLabel ?? uiText('components.remove.attachment.e97f15', { value0: title })}
          title={uiText('components.remove.attachment.d074cb')}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = '1';
            e.currentTarget.style.background = 'color-mix(in oklab, var(--lk-fg) 8%, transparent)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = '0.65';
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <Icon name="X" size="sm" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
