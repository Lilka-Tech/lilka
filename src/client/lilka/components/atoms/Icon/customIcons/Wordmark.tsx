import { LILKA_WORDMARK_PATHS, LILKA_WORDMARK_VIEWBOX } from '@brand/brand-vectors';
import { forwardRef, type SVGProps } from 'react';

/**
 * Official flat `lilka` horizontal wordmark extracted from the Adobe Illustrator master file.
 */
export const Wordmark = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>((props, ref) => {
  return (
    <svg
      ref={ref}
      viewBox={LILKA_WORDMARK_VIEWBOX}
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
      style={{ stroke: 'none', ...props.style }}
    >
      {LILKA_WORDMARK_PATHS.map((part) => (
        <path key={part.id} d={part.d} stroke="none" />
      ))}
    </svg>
  );
});

Wordmark.displayName = 'Wordmark';
