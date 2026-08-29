import lilkaLogoMark from '@brand/logo-mark.jpeg';
import { forwardRef, type SVGProps } from 'react';

/**
 * Official Lilka brand mark adapted to the shared `IconProps` SVG API.
 */
export const Logo = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>((props, ref) => {
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Lilka" {...props}>
      <title>Lilka</title>
      <image href={lilkaLogoMark} width="24" height="24" preserveAspectRatio="xMidYMid slice" />
    </svg>
  );
});

Logo.displayName = 'Logo';
