import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';
import styles from './EntityListItem.module.css';

export interface EntityListItemProps {
  fallbackIcon?: IconName;
  showAvatar?: boolean;
  name: string;
  /** Short uppercase entity kind, e.g. "AGENTE" — distinguishes these rows from chat history. */
  typeLabel?: string;
  meta?: string;
  active?: boolean;
  onClick: () => void | Promise<void>;
}

function normalizeEntityText(value: string | undefined, fallback: string): string {
  const normalized = value?.trim().replace(/\s+/gu, ' ');
  return normalized || fallback;
}

/**
 * EntityListItem — a card-like row for agents/agencies/projects. Uses a boxed
 * avatar plus an explicit uppercase type tag so entity lists are not mistaken
 * for conversation history (which renders via `ConvItem`).
 */
export function EntityListItem({ fallbackIcon, showAvatar = true, name, typeLabel, meta, active = false, onClick }: EntityListItemProps) {
  const reduced = useReducedMotion();
  const safeName = normalizeEntityText(name, uiText('components.unnamed.item.74e927'));
  const safeTypeLabel = typeLabel ? normalizeEntityText(typeLabel, '') : '';
  const safeMeta = meta ? normalizeEntityText(meta, '') : '';
  const selectedLabel = active ? ', selecionado' : '';

  return (
    <button
      type="button"
      onClick={() => void onClick()}
      aria-current={active ? 'true' : undefined}
      aria-label={`${safeTypeLabel ? `${safeTypeLabel}: ` : ''}${safeName}${safeMeta ? `, ${safeMeta}` : ''}${selectedLabel}`}
      title={`${safeName}${safeMeta ? ` · ${safeMeta}` : ''}`}
      data-motion={reduced ? 'reduce' : 'full'}
      className={cn(styles.row, !reduced && 'lk-row-motion')}
      style={{
        transition: reduced ? 'none' : undefined,
        background: active ? 'var(--lk-accent-soft)' : 'transparent',
        border: `1px solid ${active ? 'var(--lk-accent)' : 'transparent'}`,
        color: active ? 'var(--lk-accent)' : 'var(--lk-fg)',
      }}
    >
      {showAvatar && (
        <span className={styles.avatar} aria-hidden="true">
          {<Icon name={fallbackIcon ?? 'File'} size="sm" />}
        </span>
      )}
      <div className={styles.main}>
        <Inline gap={6} align="baseline" className={styles.nameRow}>
          <Text as="span" size={13} weight={600} leading={1.35} className={`${styles.name} ${styles.nameText}`}>
            {safeName}
          </Text>
          {safeTypeLabel && <span className={styles.typeTag}>{safeTypeLabel}</span>}
        </Inline>
        {safeMeta && (
          <Text as="div" size={11} tone="muted" className={styles.meta}>
            {safeMeta}
          </Text>
        )}
      </div>
    </button>
  );
}
