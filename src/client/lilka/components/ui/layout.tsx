import { type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './layout.module.css';

/**
 * Layout primitives. They exist to remove the most repeated inline styles in
 * the app (display/flex/gap/align/padding) without inventing a second token
 * system: the allowed spacing values are the only ones the app actually uses.
 *
 * Dynamic values (measured widths, transforms) stay inline; static layout goes
 * through these primitives or a feature CSS module.
 */

export const SPACE_VALUES = [0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32] as const;
export type Space = (typeof SPACE_VALUES)[number];

export type Align = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
export type Justify = 'start' | 'center' | 'end' | 'between';

interface LayoutBaseProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  as?: ElementType;
  /** Forwarded to the rendered element (React 19 treats ref as a normal prop). */
  ref?: Ref<HTMLElement>;
  gap?: Space;
  padding?: Space;
  align?: Align;
  justify?: Justify;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export interface StackProps extends LayoutBaseProps {}

export interface InlineProps extends LayoutBaseProps {
  wrap?: boolean;
}

export interface GridProps extends LayoutBaseProps {
  /** Fixed column count; use `minColumnWidth` for auto-fill grids. */
  columns?: 1 | 2 | 3 | 4 | 5 | 6;
  /** Auto-fill with a minimum column width in px (dynamic, kept inline). */
  minColumnWidth?: number;
}

const layoutProps = ({ gap, padding, align, justify }: LayoutBaseProps) => ({
  'data-gap': gap,
  'data-padding': padding,
  'data-align': align,
  'data-justify': justify,
});

/** Vertical flex container. */
export function Stack({ as: Comp = 'div', gap, padding, align, justify, className, style, children, ...rest }: StackProps) {
  return (
    <Comp className={cn(styles.stack, className)} style={style} {...layoutProps({ gap, padding, align, justify })} {...rest}>
      {children}
    </Comp>
  );
}

/** Horizontal flex container; centers items by default. */
export function Inline({
  as: Comp = 'div',
  gap,
  padding,
  align = 'center',
  justify,
  wrap = false,
  className,
  style,
  children,
  ...rest
}: InlineProps) {
  return (
    <Comp
      className={cn(styles.inline, className)}
      style={style}
      data-wrap={wrap ? 'true' : undefined}
      {...layoutProps({ gap, padding, align, justify })}
      {...rest}
    >
      {children}
    </Comp>
  );
}

/** Grid container; fixed columns or auto-fill by minimum column width. */
export function Grid({ as: Comp = 'div', gap, padding, align, justify, columns, minColumnWidth, className, style, children, ...rest }: GridProps) {
  const gridStyle: CSSProperties | undefined = minColumnWidth
    ? { gridTemplateColumns: `repeat(auto-fill, minmax(${minColumnWidth}px, 1fr))`, ...style }
    : style;
  return (
    <Comp
      className={cn(styles.grid, className)}
      style={gridStyle}
      data-columns={minColumnWidth ? undefined : columns}
      {...layoutProps({ gap, padding, align, justify })}
      {...rest}
    >
      {children}
    </Comp>
  );
}
