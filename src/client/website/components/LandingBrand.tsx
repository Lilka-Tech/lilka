import {
  LILKA_MARK_PATHS,
  LILKA_MARK_RADIUS,
  LILKA_MARK_TONES,
  LILKA_MARK_VIEWBOX,
  LILKA_WORDMARK_PATHS,
  LILKA_WORDMARK_VIEWBOX,
  type LilkaMarkTone,
} from '@brand/brand-vectors';
import { landingCopy } from '../copy/landing.pt';

/**
 * Official flat Lilka `lk` monogram extracted from the Adobe Illustrator master file.
 * Supports all 6 official brand board colorways with zero 3D, bevels, or shadows.
 */
export function LilkaMark({ size = 'md', tone = 'chartreuse' }: { size?: 'sm' | 'md'; tone?: LilkaMarkTone }) {
  const dim = size === 'sm' ? 20 : 28;
  const palette = LILKA_MARK_TONES[tone];

  return (
    <span className={`lk-brand-icon-wrap lk-brand-icon-wrap--${size}`} aria-hidden="true">
      <svg width={dim} height={dim} viewBox={LILKA_MARK_VIEWBOX} fill="none" xmlns="http://www.w3.org/2000/svg" className="lk-brand-icon" aria-hidden="true">
        <rect
          x={palette.border ? 1.5 : 0}
          y={palette.border ? 1.5 : 0}
          width={palette.border ? 61 : 64}
          height={palette.border ? 61 : 64}
          rx={palette.border ? LILKA_MARK_RADIUS - 1 : LILKA_MARK_RADIUS}
          fill={palette.bg}
          stroke={palette.border ?? undefined}
          strokeWidth={palette.border ? 3 : undefined}
        />
        {LILKA_MARK_PATHS.map((part) => (
          <path key={part.id} d={part.d} fill={palette.fg} />
        ))}
      </svg>
    </span>
  );
}

/**
 * Official flat Lilka brand lockup combining the `lk` monogram and the
 * real horizontal `lilka` vector wordmark from the Adobe Illustrator master file.
 */
export function LilkaWordmark({ href = '/', compact = false }: { href?: string; compact?: boolean }) {
  return (
    <a className={`lk-brand${compact ? ' is-compact' : ''}`} href={href} aria-label={landingCopy.brand.ariaLabel}>
      <LilkaMark size={compact ? 'sm' : 'md'} tone="chartreuse" />
      <svg
        className="lk-brand-wordmark lk-brand-wordmark--svg"
        viewBox={LILKA_WORDMARK_VIEWBOX}
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {LILKA_WORDMARK_PATHS.map((part) => (
          <path key={part.id} d={part.d} />
        ))}
      </svg>
      <span className="visually-hidden">{landingCopy.brand.name}</span>
    </a>
  );
}
