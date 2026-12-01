import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { ModuleField } from './components/ModuleField';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WaterBlocks } from './components/WaterBlocks';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
import { landingCopy } from './copy/landing.en';
import { type TourScene, tourAsset, tourFrame } from './landing-media';

const copy = landingCopy;

function preferredDownload(config: ReturnType<typeof getWebsiteConfig>) {
  if (typeof navigator === 'undefined') return { url: config.lilkaDownloadUrl, label: 'macOS' };
  const platform = navigator.platform ?? '';
  const userAgent = navigator.userAgent ?? '';
  if (/Win/i.test(platform) || /Windows/i.test(userAgent)) return { url: config.lilkaWindowsDownloadUrl, label: 'Windows' };
  if (/Linux/i.test(platform) || /Linux/i.test(userAgent)) return { url: config.lilkaLinuxDownloadUrl, label: 'Linux' };
  return { url: config.lilkaDownloadUrl, label: 'macOS' };
}

/**
 * Text with an entrance animation. The full string stays in a single element so screen readers
 * read it normally; a decorative CSS class drives the reveal. Under reduced motion the class is
 * dropped and the text renders plain and legible.
 */
function AnimatedText({
  as: Tag = 'span',
  reduced,
  className,
  children,
}: {
  as?: 'h1' | 'h2' | 'span';
  reduced: boolean;
  className?: string;
  children: ReactNode;
}) {
  const classes = ['anim-text', reduced ? '' : 'is-animated', className].filter(Boolean).join(' ');
  return <Tag className={classes}>{children}</Tag>;
}

/** True while the element is near the viewport; used to play tours only when they can be seen. */
function useNearViewport<T extends Element>(ref: { current: T | null }, margin = '160px') {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: `${margin} 0px` });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, margin]);
  return near;
}

/** A screencast of the real app. Plays muted while visible; the poster stands in when motion is reduced. */
function Tour({ scene, caption, alt }: { scene: TourScene; caption: string; alt: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const near = useNearViewport(video);
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (!near || paused || reduced) element.pause();
    else void element.play().catch(() => undefined);
  }, [near, paused, reduced]);
  const poster = tourAsset(scene, 'jpg');
  return (
    <figure className="tour">
      <div className="tour-frame">
        {failed || reduced ? (
          <img src={poster} alt={alt} width={tourFrame.width} height={tourFrame.height} loading="lazy" />
        ) : (
          <video
            ref={video}
            muted
            loop
            playsInline
            preload="metadata"
            poster={poster}
            aria-label={alt}
            width={tourFrame.width}
            height={tourFrame.height}
            onError={() => setFailed(true)}
          >
            <source src={tourAsset(scene, 'mp4')} type="video/mp4" />
            <source src={tourAsset(scene, 'webm')} type="video/webm" />
          </video>
        )}
        {!failed && !reduced && (
          <button className="tour-toggle" type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused}>
            {paused ? copy.tourControls.play : copy.tourControls.pause}
          </button>
        )}
      </div>
      <figcaption>
        <span>{caption}</span>
        <span className="tour-note">{copy.tourNote}</span>
      </figcaption>
    </figure>
  );
}

/**
 * An editorial section. The heading and prose sit in a reading column; the media (a real product
 * tour, screenshots, or a diagram) sits beside it and alternates sides down the page. The imagery
 * and the generous spacing do the dividing — no margin labels, no hairline rules. `kicker` is a
 * small, quiet lead-in (not a tracked-out margin tag).
 */
function Section({
  id,
  kicker,
  title,
  reduced,
  media,
  side = 'right',
  wide = false,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  reduced: boolean;
  media?: ReactNode;
  side?: 'left' | 'right';
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`editorial${media ? '' : ' is-textonly'}${wide ? ' is-wide' : ''} side-${side}`}>
      <div className="measure-wide editorial-grid">
        <div className="editorial-text">
          <p className="editorial-kicker">{kicker}</p>
          {/* keep .chapter-body wrapper so the animated h2 keeps its hook and rhythm */}
          <div className="chapter-body">
            <AnimatedText as="h2" reduced={reduced}>
              {title}
            </AnimatedText>
            {children}
          </div>
        </div>
        {media && <div className="editorial-media">{media}</div>}
      </div>
    </section>
  );
}

/** The versioned project harness in git, and what stays on the machine. Typographic, not a card kit. */
function HarnessDiagram() {
  const { folder, entries, excluded, branch, caption } = copy.share.diagram;
  return (
    <figure className="diagram diagram-sharing">
      <div className="diagram-tree" aria-hidden="true">
        <div className="diagram-root">{folder}</div>
        <ul>
          {entries.map((entry) => (
            <li key={entry}>{entry}/</li>
          ))}
        </ul>
      </div>
      <svg className="diagram-link" viewBox="0 0 160 220" aria-hidden="true" focusable="false">
        <path d="M0 110 H60 C100 110 100 40 140 40" />
        <path d="M0 110 H60 C100 110 100 180 140 180" />
        <circle cx="140" cy="40" r="4" />
        <circle cx="140" cy="180" r="4" />
      </svg>
      <div className="diagram-targets" aria-hidden="true">
        <div className="diagram-target is-shared">
          <span className="diagram-target-kind">git</span>
          <span className="diagram-target-name">{branch}</span>
          <span className="diagram-target-note">versioned with the repository</span>
        </div>
        <div className="diagram-target is-private">
          <span className="diagram-target-kind">this machine only</span>
          {excluded.map((item) => (
            <span key={item} className="diagram-target-name">
              {item}
            </span>
          ))}
        </div>
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

export function LandingPage() {
  const downloads = getWebsiteConfig();
  const reduced = useReducedMotion();
  const download = preferredDownload(downloads);
  const cta = (
    <a className="landing-button landing-cta-interactive" href={download.url}>
      {copy.download.button}
    </a>
  );

  return (
    <div className={`site-shell landing${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader
        brandHref="/"
        links={[
          { href: '/', label: copy.nav.company },
          { href: `#${copy.product.id}`, label: copy.nav.product },
          { href: `#${copy.intent.id}`, label: copy.nav.howItWorks },
          { href: `#${copy.inspect.id}`, label: copy.nav.inspect },
          { href: `#${copy.compose.id}`, label: copy.nav.compose },
          { href: '/security', label: copy.nav.security },
        ]}
        cta={cta}
      />

      <main>
        <section id="top" className="measure hero">
          <div className="hero-grid">
            <div className="hero-statement">
              <AnimatedText as="h1" reduced={reduced}>
                {copy.hero.title}
              </AnimatedText>
              <p className="hero-lede">{copy.hero.subtitle}</p>
              <div className="hero-actions">
                {cta}
                <a className="landing-link" href={`#${copy.intent.id}`}>
                  {copy.hero.ctaSecondary}
                </a>
              </div>
              <p className="hero-trust">{copy.hero.trustCue}</p>
            </div>
            <div className="hero-figure">
              <WaterBlocks reduced={reduced} />
              <p className="hero-figure-caption">{copy.hero.stageCaption}</p>
            </div>
          </div>
        </section>

        <Section id={copy.intent.id} kicker={copy.intent.label} title={copy.intent.title} reduced={reduced}>
          {copy.intent.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Section>

        <Section
          id={copy.product.id}
          kicker={copy.product.label}
          title={copy.product.title}
          reduced={reduced}
          wide
          side="right"
          media={
            <div className="shot-stack">
              {copy.product.shots.map((shot) => (
                <figure key={shot.src} className="shot">
                  <img src={shot.src} alt={shot.alt} loading="lazy" />
                  <figcaption>{shot.caption}</figcaption>
                </figure>
              ))}
            </div>
          }
        >
          {copy.product.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Section>

        <Section
          id={copy.agency.id}
          kicker={copy.agency.label}
          title={copy.agency.title}
          reduced={reduced}
          side="left"
          media={<Tour scene="agencies" caption={copy.agency.tour.caption} alt={copy.agency.tour.alt} />}
        >
          <p className="punchline">
            {copy.agency.punchline} {copy.agency.punchlineEmphasis}
          </p>
          {copy.agency.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <figure className="agency-figure">
            <ModuleField reduced={reduced} />
            <figcaption>{copy.agency.figureCaption}</figcaption>
          </figure>
        </Section>

        <Section
          id={copy.teach.id}
          kicker={copy.teach.label}
          title={copy.teach.title}
          reduced={reduced}
          side="right"
          media={<Tour scene="context" caption={copy.teach.tour.caption} alt={copy.teach.tour.alt} />}
        >
          {copy.teach.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Section>

        <Section
          id={copy.inspect.id}
          kicker={copy.inspect.label}
          title={copy.inspect.title}
          reduced={reduced}
          side="left"
          media={<Tour scene="transparency" caption={copy.inspect.tour.caption} alt={copy.inspect.tour.alt} />}
        >
          {copy.inspect.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <dl className="facets">
            {copy.inspect.facets.map((facet) => (
              <div key={facet.name} className="facet">
                <dt>{facet.name}</dt>
                <dd>{facet.body}</dd>
              </div>
            ))}
          </dl>
          <p className="permission-line">{copy.inspect.permissionLine}</p>
          <div className="editorial-media-inline">
            <Tour scene="permissions" caption={copy.inspect.permissionTour.caption} alt={copy.inspect.permissionTour.alt} />
          </div>
        </Section>

        <Section id={copy.compose.id} kicker={copy.compose.label} title={copy.compose.title} reduced={reduced}>
          {copy.compose.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <ul className="pieces">
            {copy.compose.pieces.map((piece) => (
              <li key={piece}>{piece}</li>
            ))}
          </ul>
        </Section>

        <Section id={copy.share.id} kicker={copy.share.label} title={copy.share.title} reduced={reduced} side="right" media={<HarnessDiagram />}>
          {copy.share.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <p className="soon">{copy.share.marketplaceNote}</p>
        </Section>

        <Section id={copy.trust.id} kicker={copy.trust.label} title={copy.trust.title} reduced={reduced}>
          {copy.trust.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <a className="landing-link" href={copy.trust.linkHref}>
            {copy.trust.link}
          </a>
        </Section>

        <section id={copy.download.id} className="measure closing">
          <h2>
            {copy.download.title} {copy.download.titleEmphasis}
          </h2>
          <p className="closing-note">{copy.download.body}</p>
          {cta}
          <div className="download-platforms">
            <a className="landing-link" href={downloads.lilkaDownloadUrl}>
              macOS (Apple Silicon)
            </a>
            <a className="landing-link" href={downloads.lilkaWindowsDownloadUrl}>
              Windows (x64)
            </a>
            <a className="landing-link" href={downloads.lilkaLinuxDownloadUrl}>
              Linux (AppImage)
            </a>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
