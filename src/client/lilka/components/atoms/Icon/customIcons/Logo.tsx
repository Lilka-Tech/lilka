import { forwardRef, type SVGProps } from 'react';

/**
 * Custom Lilka logo glyph — italic "L" rendered as an SVG path so it can
 * participate in the same `IconProps` API as lucide icons. Uses `currentColor`
 * for fill (filled glyph, not stroked) so it adapts to text color.
 *
 * Why custom: the mock uses an italic serif "L" as the brand mark, which
 * has no equivalent in lucide-react's icon set.
 */
export const Logo = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>((props, ref) => {
  return (
    <svg ref={ref} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Lilka" {...props}>
      <title>Lilka</title>
      <text
        x="50%"
        y="52%"
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily='"Inter", "Helvetica Neue", Helvetica, Arial, sans-serif'
        fontSize="16"
        fontStyle="italic"
        fontWeight="700"
        fill="currentColor"
        stroke="none"
      >
        L
      </text>
    </svg>
  );
});

Logo.displayName = 'Logo';
