import type { ReactNode } from 'react';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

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
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        padding: '8px 0',
        gap: 12,
        minWidth: 0,
        minHeight: 44,
      }}
    >
      <Text
        as="div"
        title={normalizedLabel}
        size={12}
        weight={500}
        tone="secondary"
        style={{
          flex: '0 1 140px',
          minWidth: 96,
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {normalizedLabel}
      </Text>
      <div style={{ flex: '1 1 220px', minWidth: 0, maxWidth: '100%' }}>{children}</div>
    </div>
  );
}
