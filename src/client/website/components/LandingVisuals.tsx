import { type LandingVisualKey, landingVisuals } from '../landing-media';

/**
 * Flat framed screenshot renderer for real 2x Lilka desktop captures.
 * - Hero (LCP): `fetchPriority="high"`, eager loading, explicit dimensions.
 * - Below-the-fold: `loading="lazy"` alone, explicit dimensions (no fetchPriority="low").
 */
export function AppScreenshot({ assetKey, alt, caption, priority = false }: { assetKey: LandingVisualKey; alt: string; caption?: string; priority?: boolean }) {
  const asset = landingVisuals[assetKey];
  return (
    <div className="lk-frame">
      <div className="lk-frame-bar" aria-hidden="true">
        <span className="lk-frame-dot" />
        <span className="lk-frame-caption">{caption ?? asset.caption}</span>
      </div>
      <picture className="lk-picture">
        <source srcSet={asset.webp} type="image/webp" />
        <img
          src={asset.png}
          alt={alt}
          width={asset.width}
          height={asset.height}
          className="lk-visual-img"
          decoding={priority ? 'sync' : 'async'}
          {...(priority ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const })}
        />
      </picture>
    </div>
  );
}

export function HeroVisual({ alt }: { alt: string }) {
  return (
    <figure className="lk-visual lk-visual--hero">
      <AppScreenshot assetKey="hero" alt={alt} priority />
    </figure>
  );
}
