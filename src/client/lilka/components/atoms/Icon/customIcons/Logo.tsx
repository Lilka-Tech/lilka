import lilkaIcon from '@brand/icon.png';
import { forwardRef, type SVGProps } from 'react';

/**
 * Official Lilka brand mark adapted to the shared `IconProps` SVG API.
 */
export const Logo = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>((props, ref) => {
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Lilka" {...props}>
      <title>Lilka</title>
      <image href={lilkaIcon} width="24" height="24" preserveAspectRatio="xMidYMid meet" />
    </svg>
  );
});

Logo.displayName = 'Logo';
