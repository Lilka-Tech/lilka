import type { ReactNode } from 'react';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './Row.module.css';

export interface RowProps {
  label: string;
  children: ReactNode;
}

/**
 * Row — 140px label + flexible content grid row.
 * Mirrors mock `Row` (agent-config.jsx:207-214).
 */
export function Row({ label, children }: RowProps) {
  const normalizedLabel = label.trim() || uiText('components.field.9c0347');

  return (
    <div className={styles.row}>
      <Text
        as="div"
        title={normalizedLabel}
        size={12}
        weight={500}
        tone="secondary"
        className={styles.label}
      >
        {normalizedLabel}
      </Text>
      <div className={styles.content}>{children}</div>
    </div>
  );
}
