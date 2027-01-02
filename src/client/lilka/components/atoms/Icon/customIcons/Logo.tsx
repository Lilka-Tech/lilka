import { LILKA_BRAND_COLORS, LILKA_MARK_PATHS, LILKA_MARK_RADIUS, LILKA_MARK_VIEWBOX } from '@brand/brand-vectors';
import { forwardRef, type SVGProps } from 'react';

/**
 * Official flat Lilka `lk` monogram extracted from the Adobe Illustrator master file.
 */
export const Logo = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>((props, ref) => {
  return (
    <svg
      ref={ref}
      viewBox={LILKA_MARK_VIEWBOX}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Lilka"
      {...props}
      style={{ stroke: 'none', ...props.style }}
    >
      <title>Lilka</title>
      <rect width="64" height="64" rx={LILKA_MARK_RADIUS} fill={LILKA_BRAND_COLORS.chartreuse} stroke="none" />
      {LILKA_MARK_PATHS.map((part) => (
        <path key={part.id} d={part.d} fill={LILKA_BRAND_COLORS.moss} stroke="none" />
      ))}
    </svg>
  );
});

Logo.displayName = 'Logo';
