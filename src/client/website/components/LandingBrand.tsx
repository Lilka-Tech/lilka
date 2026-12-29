import { landingCopy } from '../copy/landing.pt';

/**
 * Official flat Lilka `lk` monogram square emblem (`#386641` on `#CBD500`).
 * Supports the official brand contrast variants with zero 3D, bevels or shadows.
 */
export function LilkaMark({ size = 'md', tone = 'chartreuse' }: { size?: 'sm' | 'md'; tone?: 'light' | 'dark' | 'chartreuse' | 'mono' }) {
  const dim = size === 'sm' ? 20 : 28;
  const palette =
    tone === 'mono'
      ? { bg: '#000000', stroke: '#F2F2F2', border: '#F2F2F2' }
      : tone === 'dark'
        ? { bg: '#000000', stroke: '#CBD500', border: '#CBD500' }
        : { bg: '#CBD500', stroke: '#386641', border: 'transparent' };

  return (
    <span className={`lk-brand-icon-wrap lk-brand-icon-wrap--${size}`} aria-hidden="true">
      <svg width={dim} height={dim} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" className="lk-brand-icon" aria-hidden="true">
        <rect
          x={palette.border === 'transparent' ? 0 : 0.75}
          y={palette.border === 'transparent' ? 0 : 0.75}
          width={palette.border === 'transparent' ? 32 : 30.5}
          height={palette.border === 'transparent' ? 32 : 30.5}
          rx="4"
          fill={palette.bg}
          stroke={palette.border === 'transparent' ? undefined : palette.border}
          strokeWidth={palette.border === 'transparent' ? undefined : 1.5}
        />
        <path
          d="M9 7v13.5c0 2.5 1.8 4.2 4.3 4.2 1.7 0 3.1-.8 4.1-2.2"
          stroke={palette.stroke}
          strokeWidth="3.2"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        <path d="M16 7v17.5" stroke={palette.stroke} strokeWidth="3.2" strokeLinecap="square" />
        <path d="M23.5 13.5L16.5 20l7 4.5" stroke={palette.stroke} strokeWidth="3.2" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    </span>
  );
}

/**
 * Official flat Lilka brand lockup combining the `lk` monogram and the
 * lowercase `lilka` wordmark in Oswald condensed typography.
 */
export function LilkaWordmark({ href = '/', compact = false }: { href?: string; compact?: boolean }) {
  return (
    <a className={`lk-brand${compact ? ' is-compact' : ''}`} href={href} aria-label={landingCopy.brand.ariaLabel}>
      <LilkaMark size={compact ? 'sm' : 'md'} tone="chartreuse" />
      <span className="lk-brand-wordmark lk-brand-wordmark--text" aria-hidden="true">
        lilka
      </span>
      <span className="visually-hidden">{landingCopy.brand.name}</span>
    </a>
  );
}
