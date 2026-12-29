import { forwardRef, type SVGProps } from 'react';

/**
 * Official flat Lilka `lk` monogram (`#386641` emblem on `#CBD500` square, 4px radius).
 * Zero gradients, zero 3D, zero drop shadows.
 */
export const Logo = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>((props, ref) => {
  return (
    <svg ref={ref} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Lilka" {...props}>
      <title>Lilka</title>
      <rect width="32" height="32" rx="4" fill="#CBD500" />
      <path d="M9 7v13.5c0 2.5 1.8 4.2 4.3 4.2 1.7 0 3.1-.8 4.1-2.2" stroke="#386641" strokeWidth="3.2" strokeLinecap="square" strokeLinejoin="miter" />
      <path d="M16 7v17.5" stroke="#386641" strokeWidth="3.2" strokeLinecap="square" />
      <path d="M23.5 13.5L16.5 20l7 4.5" stroke="#386641" strokeWidth="3.2" strokeLinecap="square" strokeLinejoin="miter" />
    </svg>
  );
});

Logo.displayName = 'Logo';
