import { ArrowRight, RotateCcw } from 'lucide-react';
import { landingCopy } from '../copy/landing.pt';
import { type LandingVisualKey, landingVisuals } from '../landing-media';

/**
 * Flat framed screenshot renderer for real 2x Lilka desktop captures.
 * - Hero (LCP): `fetchPriority="high"`, eager loading, explicit dimensions.
 * - Below-the-fold: `loading="lazy"` alone, explicit dimensions.
 */
function AppScreenshot({ assetKey, alt, priority = false }: { assetKey: LandingVisualKey; alt: string; priority?: boolean }) {
  const asset = landingVisuals[assetKey];
  return (
    <div className="lk-frame">
      <div className="lk-frame-bar" aria-hidden="true">
        <span className="lk-frame-dot" />
        <span className="lk-frame-caption">{asset.caption}</span>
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

/** Section 1 — Real app capture of Workspace > Lines (`harness-engineer`). */
export function HeroVisual() {
  return (
    <figure className="lk-visual lk-visual--hero">
      <AppScreenshot assetKey="hero" alt={landingCopy.hero.visualAlt} priority />
    </figure>
  );
}

/** Section 4 — Real app capture of Project Harness > Lines > Workflow. */
export function TransparencyVisual() {
  return (
    <figure className="lk-visual lk-visual--transparency">
      <AppScreenshot assetKey="transparency" alt={landingCopy.transparency.visualAlt} />
    </figure>
  );
}

/** Section 5 — Real app capture of Console > Hooks. */
export function ToolsVisual() {
  return (
    <figure className="lk-visual lk-visual--tools">
      <AppScreenshot assetKey="tools" alt={landingCopy.tools.visualAlt} />
    </figure>
  );
}

/** Section 6 — Flat closed-loop Lines diagram (`01 -> 04` + `#CBD500` `send_task` return arc). */
export function LinesStationsVisual() {
  const { stations, returnLoopLabel } = landingCopy.lines;
  return (
    <figure className="lk-lines-diagram" aria-label="Diagrama em ciclo fechado de Lines e Stations">
      <div className="lk-lines-loop-bar">
        <span className="lk-lines-loop-pill">
          <RotateCcw size={13} aria-hidden="true" />
          <code>send_task</code>
          <span>04 → 02 · {returnLoopLabel}</span>
        </span>
      </div>
      <ol className="lk-lines-track">
        {stations.map((station, idx) => (
          <li key={station.index} className="lk-lines-node-wrap">
            <div className={`lk-lines-node${station.index === '04' ? ' is-gate' : ''}`}>
              <span className="lk-lines-index">{station.index}</span>
              <strong className="lk-lines-name">{station.name}</strong>
              {station.index === '04' ? <span className="lk-lines-gate-tag">Gate</span> : null}
            </div>
            {idx < stations.length - 1 ? (
              <span className="lk-lines-arrow" aria-hidden="true">
                <ArrowRight size={14} />
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** Section 8 — Real app capture of Workspace > Git Diff (`harness-engineer`). */
export function DotagentsVisual() {
  return (
    <figure className="lk-visual lk-visual--dotagents">
      <AppScreenshot assetKey="dotagents" alt={landingCopy.dotagents.visualAlt} />
    </figure>
  );
}
