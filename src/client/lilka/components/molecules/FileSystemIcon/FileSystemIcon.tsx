import type { CSSProperties, ReactNode } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export interface FileSystemIconGlyphProps {
  icon: IconName;
  isDirectory: boolean;
  variant?: 'inline' | 'tile';
  selected?: boolean;
  color?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

const inlineBoxStyle: CSSProperties = {
  width: 14,
  height: 14,
  flex: '0 0 14px',
  display: 'inline-grid',
  placeItems: 'center',
};

const tileBoxStyle: CSSProperties = {
  width: 64,
  height: 80,
  borderRadius: 8,
  display: 'grid',
  placeItems: 'center',
  position: 'relative',
  boxShadow: 'var(--lk-sh-2, 0 1px 2px rgba(0,0,0,.12))',
  border: '1px solid var(--lk-border)',
};

export function FileSystemIconGlyph({ icon, isDirectory, variant = 'inline', selected = false, color, style, children }: FileSystemIconGlyphProps) {
  const resolvedColor = color ?? (isDirectory ? 'var(--lk-accent)' : 'var(--lk-fg-4)');

  if (variant === 'tile') {
    return (
      <div
        style={{
          ...tileBoxStyle,
          background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-3)',
          color: resolvedColor,
          ...style,
        }}
      >
        <Icon name={icon} size="lg" style={{ width: 30, height: 30 }} />
        {children}
      </div>
    );
  }

  return (
    <span style={{ ...inlineBoxStyle, color: resolvedColor, ...style }} aria-hidden="true">
      <Icon name={icon} size="sm" style={{ width: 12, height: 12 }} />
    </span>
  );
}
