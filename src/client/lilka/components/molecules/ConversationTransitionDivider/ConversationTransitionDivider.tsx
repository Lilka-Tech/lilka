import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export interface ConversationTransitionDividerProps {
  children: ReactNode;
  ariaLabel: string;
  info?: string;
}

const rootStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  margin: '6px 0',
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  lineHeight: 1.4,
  fontFamily: 'var(--lk-ff)',
};

const lineStyle: CSSProperties = {
  flex: 1,
  height: 1,
  background: 'color-mix(in srgb, var(--lk-border) 72%, transparent)',
};

const contentStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  minWidth: 0,
  flexShrink: 0,
};

const textStyle: CSSProperties = {
  color: 'var(--lk-fg-3)',
  whiteSpace: 'nowrap',
};

const iconStyle: CSSProperties = {
  color: 'var(--lk-fg-3)',
  opacity: 0.82,
  flexShrink: 0,
};

export function ConversationTransitionDivider({ children, ariaLabel, info }: ConversationTransitionDividerProps) {
  return (
    <div role="note" aria-label={ariaLabel} style={rootStyle}>
      <div aria-hidden="true" style={lineStyle} />
      <div style={contentStyle}>
        <Icon name="Box" size="sm" style={iconStyle} aria-hidden="true" />
        <span style={textStyle}>{children}</span>
        <span title={info} style={iconStyle} aria-hidden={info ? undefined : true}>
          <Icon name="Info" size="sm" style={iconStyle} />
        </span>
      </div>
      <div aria-hidden="true" style={lineStyle} />
    </div>
  );
}
