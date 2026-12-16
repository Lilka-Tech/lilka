import { RotateCcw } from 'lucide-react';
import { landingCopy } from '../copy/landing.pt';
import { type LandingVisualKey, landingVisuals } from '../landing-media';

/**
 * Optimized `<picture>` renderer for the studio 3D landing assets.
 * Follows modern web image priority guidance:
 * - Hero (LCP): `fetchPriority="high"`, eager loading, explicit dimensions.
 * - Below-the-fold: `loading="lazy"` alone (no `fetchPriority`), explicit dimensions.
 */
function StudioPicture({ assetKey, alt, priority = false, className }: { assetKey: LandingVisualKey; alt: string; priority?: boolean; className?: string }) {
  const asset = landingVisuals[assetKey];
  return (
    <picture className="lk-picture">
      <source srcSet={asset.webp} type="image/webp" />
      <img
        src={asset.png}
        alt={alt}
        width={asset.width}
        height={asset.height}
        className={className}
        decoding={priority ? 'sync' : 'async'}
        {...(priority ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const })}
      />
    </picture>
  );
}

/** Section 1 — Hero interlocking glass & dark brushed-metal modular sculpture. */
export function HeroVisual() {
  return (
    <figure className="lk-visual lk-visual--hero">
      <div className="lk-hero-stage">
        <StudioPicture assetKey="hero" alt={landingCopy.hero.visualAlt} priority className="lk-visual-img" />
      </div>
      <figcaption className="lk-hero-caption">
        {landingCopy.hero.visualCaption.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Section 2 — Exploded translucent glass stack with architectural callout lines & crisp labels. */
export function TransparencyVisual() {
  return (
    <figure className="lk-visual lk-visual--transparency">
      <div className="lk-layers-stage">
        <StudioPicture assetKey="transparency" alt={landingCopy.transparency.visualAlt} className="lk-visual-img" />

        {/* Architectural leader lines anchored directly to each frosted-glass layer */}
        <svg className="lk-layers-svg" viewBox="0 0 800 600" fill="none" aria-hidden="true" focusable="false">
          {/* Contexto (top plate, left) */}
          <line x1="158" y1="168" x2="232" y2="168" stroke="rgba(226, 232, 240, 0.38)" strokeWidth="1" />
          <circle cx="234" cy="168" r="2.75" fill="#E5E9F0" />

          {/* Regras (2nd plate, right) */}
          <line x1="566" y1="248" x2="646" y2="248" stroke="rgba(226, 232, 240, 0.38)" strokeWidth="1" />
          <circle cx="564" cy="248" r="2.75" fill="#E5E9F0" />

          {/* Tools (3rd plate, left) */}
          <line x1="138" y1="326" x2="232" y2="326" stroke="rgba(226, 232, 240, 0.38)" strokeWidth="1" />
          <circle cx="234" cy="326" r="2.75" fill="#E5E9F0" />

          {/* Permissões (bottom plate, right) */}
          <line x1="566" y1="414" x2="646" y2="414" stroke="rgba(226, 232, 240, 0.38)" strokeWidth="1" />
          <circle cx="564" cy="414" r="2.75" fill="#E5E9F0" />
        </svg>

        <ul className="lk-layers-labels" aria-label="Camadas visíveis do agente">
          <li className="lk-layer-tag lk-layer-tag--contexto">{landingCopy.transparency.layers[0].label}</li>
          <li className="lk-layer-tag lk-layer-tag--regras">{landingCopy.transparency.layers[1].label}</li>
          <li className="lk-layer-tag lk-layer-tag--tools">{landingCopy.transparency.layers[2].label}</li>
          <li className="lk-layer-tag lk-layer-tag--permissoes">{landingCopy.transparency.layers[3].label}</li>
        </ul>
      </div>
    </figure>
  );
}

/** Section 3 — Modular frosted-glass & brushed-metal tool keys mounted on a precision rail. */
export function ToolsVisual() {
  return (
    <figure className="lk-visual lk-visual--tools">
      <div className="lk-tools-stage">
        <StudioPicture assetKey="tools" alt={landingCopy.tools.visualAlt} className="lk-visual-img" />
      </div>
    </figure>
  );
}

/** Section 4 — Wide horizontal 3-station production rail with crisp overlaid labels & return-loop arc. */
export function LinesStationsVisual() {
  const { stations, returnLoopLabel } = landingCopy.lines;
  return (
    <figure className="lk-visual lk-visual--lines">
      <div className="lk-lines-stage">
        <StudioPicture assetKey="lines" alt={landingCopy.lines.visualAlt} className="lk-visual-img" />

        {/* Return-loop architectural vector arc from Station 03 back to Station 02 */}
        <svg className="lk-lines-arc" viewBox="0 0 1344 560" fill="none" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="lk-return-arc-stroke" x1="1024" y1="92" x2="672" y2="218" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9BA5B4" stopOpacity="0.6" />
              <stop offset="50%" stopColor="#F1F5F9" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#E2E8F0" stopOpacity="0.95" />
            </linearGradient>
          </defs>
          {/* Smooth rounded-shoulder return conduit from Station 03 top -> pill -> Station 02 top */}
          <path
            d="M 1024 220 V 134 C 1024 114 1008 100 986 100 H 710 C 688 100 672 114 672 134 V 214"
            stroke="url(#lk-return-arc-stroke)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Crisp arrowhead landing onto Station 02 */}
          <path d="M 663 203 L 672 216 L 681 203" stroke="#F1F5F9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          {/* Anchor node on Station 03 */}
          <circle cx="1024" cy="220" r="3.5" fill="#CBD5E1" />
        </svg>

        <div className="lk-return-pill">
          <RotateCcw className="lk-return-icon" aria-hidden="true" />
          <span>{returnLoopLabel}</span>
        </div>

        {/* Station identifiers cleanly aligned onto the three frosted glass enclosures */}
        <ol className="lk-stations-overlay" aria-label="Estações da linha de produção">
          {stations.map((station, index) => (
            <li key={station.index} className={`lk-station-plate lk-station-plate--${index + 1}`}>
              <span className="lk-station-index">{station.index}</span>
              <span className="lk-station-name">{station.name}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* Crisp compact station sequence for narrow mobile screens */}
      <div className="lk-stations-mobile">
        <ol className="lk-stations-mobile-list" aria-label="Estações da linha de produção">
          {stations.map((station) => (
            <li key={station.index} className="lk-stations-mobile-item">
              <span className="lk-station-index">{station.index}</span>
              <span className="lk-station-name">{station.name}</span>
            </li>
          ))}
        </ol>
        <div className="lk-stations-mobile-loop">
          <RotateCcw className="lk-return-icon" aria-hidden="true" />
          <span>03 → 02 · {returnLoopLabel}</span>
        </div>
      </div>
    </figure>
  );
}

/** Section 6 — `.agents/` translucent cartridges connected in a brushed-metal network. */
export function DotagentsVisual() {
  return (
    <figure className="lk-visual lk-visual--dotagents">
      <div className="lk-dotagents-stage">
        <StudioPicture assetKey="dotagents" alt={landingCopy.dotagents.visualAlt} className="lk-visual-img" />
      </div>
    </figure>
  );
}
