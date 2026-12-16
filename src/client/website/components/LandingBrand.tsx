import iconUrl from '@brand/icon.png';
import { landingCopy } from '../copy/landing.pt';

/**
 * Official Lilka squircle LK brand mark (`src/assets/brand/icon.png`).
 * Uses optical blend modes (`invert + screen` on dark surfaces, `multiply` on
 * brushed-platinum surfaces) so the crisp official LK mark renders cleanly
 * without any opaque white square fill.
 */
export function LilkaMark({ size = 'md', tone = 'light' }: { size?: 'sm' | 'md'; tone?: 'light' | 'dark' }) {
  return (
    <span className={`lk-brand-icon-wrap lk-brand-icon-wrap--${size}`} aria-hidden="true">
      <img src={iconUrl} alt="" className={`lk-brand-icon lk-brand-icon--${tone}`} width={size === 'sm' ? 18 : 28} height={size === 'sm' ? 18 : 28} />
    </span>
  );
}

/**
 * Official Lilka brand lockup combining the squircle LK mark (`@brand/icon.png`)
 * and the official Lilka horizontal wordmark (`@brand/logo.png`).
 */
export function LilkaWordmark({ href = '/', compact = false }: { href?: string; compact?: boolean }) {
  return (
    <a className={`lk-brand${compact ? ' is-compact' : ''}`} href={href} aria-label={landingCopy.brand.ariaLabel}>
      <LilkaMark size={compact ? 'sm' : 'md'} tone="light" />
      <span className="lk-brand-wordmark" aria-hidden="true" />
      <span className="visually-hidden">{landingCopy.brand.name}</span>
    </a>
  );
}
