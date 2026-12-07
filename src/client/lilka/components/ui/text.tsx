import type { CSSProperties, ElementType, HTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './text.module.css';

/**
 * Text primitive. It owns the readable type scale and the semantic text tones,
 * so features never decide a color or an arbitrary px size by hand.
 */

export const TEXT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export type TextWeight = 400 | 500 | 600 | 700;
export type TextTone = 'default' | 'secondary' | 'muted' | 'subtle' | 'accent' | 'ok' | 'run' | 'err' | 'info' | 'inherit';
export type TextLeading = 1.2 | 1.3 | 1.35 | 1.4 | 1.45 | 1.5 | 1.6;

export interface TextProps extends Omit<HTMLAttributes<HTMLElement>, 'children' | 'color'> {
  as?: ElementType;
  /** Forwarded to the rendered element (React 19 treats ref as a normal prop). */
  ref?: Ref<HTMLElement>;
  /** Label association when `as="label"` (not part of HTMLAttributes). */
  htmlFor?: string;
  size?: TextSize;
  weight?: TextWeight;
  tone?: TextTone;
  leading?: TextLeading;
  mono?: boolean;
  truncate?: boolean;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const SIZE_CLASS: Record<TextSize, string> = {
  10: styles.size10,
  11: styles.size11,
  12: styles.size12,
  13: styles.size13,
  14: styles.size14,
  15: styles.size15,
  16: styles.size16,
  18: styles.size18,
};

const WEIGHT_CLASS: Record<TextWeight, string> = {
  400: styles.weight400,
  500: styles.weight500,
  600: styles.weight600,
  700: styles.weight700,
};

const TONE_CLASS: Record<TextTone, string> = {
  default: styles.toneDefault,
  secondary: styles.toneSecondary,
  muted: styles.toneMuted,
  subtle: styles.toneSubtle,
  accent: styles.toneAccent,
  ok: styles.toneOk,
  run: styles.toneRun,
  err: styles.toneErr,
  info: styles.toneInfo,
  inherit: styles.toneInherit,
};

const LEADING_CLASS: Record<TextLeading, string> = {
  1.2: styles.leading12,
  1.3: styles.leading13,
  1.35: styles.leading135,
  1.4: styles.leading14,
  1.45: styles.leading145,
  1.5: styles.leading15,
  1.6: styles.leading16,
};

export function Text({
  as: Comp = 'span',
  size,
  weight,
  tone,
  leading,
  mono = false,
  truncate = false,
  className,
  style,
  children,
  ...rest
}: TextProps) {
  return (
    <Comp
      className={cn(
        styles.text,
        size && SIZE_CLASS[size],
        weight && WEIGHT_CLASS[weight],
        tone && TONE_CLASS[tone],
        leading && LEADING_CLASS[leading],
        mono && styles.mono,
        truncate && styles.truncate,
        className,
      )}
      style={style}
      {...rest}
    >
      {children}
    </Comp>
  );
}
