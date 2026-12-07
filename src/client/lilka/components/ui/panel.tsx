import type { CSSProperties, ElementType, HTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './panel.module.css';

/**
 * Surface primitive: one bordered container with the app's radii and padding
 * scale. Replaces hand-written background/border/borderRadius/padding blocks.
 */

export const PANEL_SPACES = [0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32] as const;
export type PanelSpace = (typeof PANEL_SPACES)[number];
export type PanelRadius = 4 | 6 | 8 | 10 | 12;
export type PanelTone = 'default' | 'muted' | 'solid';

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  as?: ElementType;
  /** Forwarded to the rendered element (React 19 treats ref as a normal prop). */
  ref?: Ref<HTMLElement>;
  padding?: PanelSpace;
  radius?: PanelRadius;
  elevated?: boolean;
  tone?: PanelTone;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const TONE_CLASS: Record<PanelTone, string | undefined> = {
  default: undefined,
  muted: styles.toneMuted,
  solid: styles.toneSolid,
};

export function Panel({
  as: Comp = 'div',
  padding,
  radius = 8,
  elevated = false,
  tone = 'default',
  className,
  style,
  children,
  ...rest
}: PanelProps) {
  return (
    <Comp
      className={cn(styles.panel, elevated && styles.elevated, TONE_CLASS[tone], className)}
      data-padding={padding}
      data-radius={radius}
      style={style}
      {...rest}
    >
      {children}
    </Comp>
  );
}
