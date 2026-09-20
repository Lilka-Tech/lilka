import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { getWebsiteConfig } from './config';
import { landingCopy } from './copy/landing.en';
import './landing.css';
import { type TourScene, tourAsset, tourFrame } from './landing-media';

const docs = 'https://github.com/Lilka-Tech/lilka#readme';
const copy = landingCopy;

/**
 * Text with an entrance animation. The full string stays in a single element so screen readers
 * read it normally; only a decorative CSS class drives the reveal. When motion is reduced the
 * class is dropped and the text renders plain and legible.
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

/**
 * Decorative animated backdrop for the landing. Pure CSS gradients drift behind the content
 * (no 3D/canvas dependency, safe for every browser). Marked aria-hidden so it never enters the
 * accessibility tree. When motion is reduced the drift is dropped and a single static wash remains.
 */
function LandingBackground({ reduced }: { reduced: boolean }) {
  return (
    <div className={`landing-backdrop${reduced ? '' : ' is-animated'}`} aria-hidden="true">
      <span className="landing-backdrop-orb landing-backdrop-orb-a" />
      <span className="landing-backdrop-orb landing-backdrop-orb-b" />
      <span className="landing-backdrop-grid" />
    </div>
  );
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

/** A chapter of the argument: a running label in the margin, the statement and its evidence beside it. */
function Chapter({
  id,
  label,
  title,
  reduced,
  children,
  evidence,
}: {
  id: string;
  label: string;
  title: string;
  reduced: boolean;
  children: ReactNode;
  evidence?: ReactNode;
}) {
  return (
    <section id={id} className="chapter">
      <div className="measure chapter-grid">
        <a className="chapter-label" href={`#${id}`}>
          {label}
        </a>
        <div className="chapter-body">
          <AnimatedText as="h2" reduced={reduced}>
            {title}
          </AnimatedText>
          {children}
        </div>
      </div>
      {evidence && <div className="measure chapter-evidence">{evidence}</div>}
    </section>
  );
}

function SharingDiagram() {
  const { folder, entries, excluded, branch, caption } = copy.sharing.diagram;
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

function CloudDiagram() {
  const { local, localDetail, cloud, cloudDetail, flow, caption } = copy.cloud.diagram;
  return (
    <figure className="diagram diagram-cloud">
      <div className="diagram-node">
        <span className="diagram-node-name">{local}</span>
        <span className="diagram-node-detail">{localDetail}</span>
      </div>
      <svg className="diagram-arrow" viewBox="0 0 120 24" aria-hidden="true" focusable="false">
        <path d="M0 12 H108" />
        <path d="M100 4 L110 12 L100 20" />
      </svg>
      <div className="diagram-node is-soon">
        <span className="diagram-node-name">{cloud}</span>
        <span className="diagram-node-detail">{cloudDetail}</span>
        <ol className="diagram-flow">
          {flow.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

export function LandingPage() {
  const downloads = getWebsiteConfig();
  const reduced = useReducedMotion();
  const download = typeof navigator !== 'undefined' && /Win/i.test(navigator.platform) ? downloads.lilkaWindowsDownloadUrl : downloads.lilkaDownloadUrl;
  const cta = (
    <a className="landing-button landing-cta-interactive" href={download}>
      {copy.download.button}
    </a>
  );

  return (
    <div className={`site-shell landing${reduced ? ' is-reduced' : ''}`}>
      <LandingBackground reduced={reduced} />
      <header className="landing-header">
        <nav className="measure landing-nav" aria-label="Main navigation">
          <a className="landing-brand" href="#top" aria-label="Lilka home">
            <span className="landing-wordmark" />
          </a>
          <div className="landing-nav-links">
            <a href={`#${copy.transparency.id}`}>{copy.nav.transparency}</a>
            <a href={`#${copy.sharing.id}`}>{copy.nav.sharing}</a>
            <a href={`#${copy.context.id}`}>{copy.nav.context}</a>
            <a href={`#${copy.agencies.id}`}>{copy.nav.agencies}</a>
          </div>
          {cta}
        </nav>
      </header>

      <main>
        <section id="top" className="measure hero">
          <div className="hero-statement">
            <AnimatedText as="h1" reduced={reduced}>
              {copy.hero.title}
            </AnimatedText>
            <p className="hero-lede">{copy.hero.subtitle}</p>
            <div className="hero-actions">
              {cta}
              <a className="landing-link" href={`#${copy.transparency.id}`}>
                {copy.hero.ctaSecondary}
              </a>
            </div>
          </div>
        </section>

        <Chapter
          id={copy.transparency.id}
          label={copy.transparency.label}
          title={copy.transparency.title}
          reduced={reduced}
          evidence={<Tour scene="transparency" caption={copy.transparency.tour.caption} alt={copy.transparency.tour.alt} />}
        >
          {copy.transparency.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <p>
            <strong>{copy.transparency.plugins.lead}</strong> {copy.transparency.plugins.emphasis}
          </p>
          <p>{copy.transparency.plugins.body}</p>
        </Chapter>

        <Chapter id={copy.sharing.id} label={copy.sharing.label} title={copy.sharing.title} reduced={reduced} evidence={<SharingDiagram />}>
          {copy.sharing.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Chapter>

        <Chapter
          id={copy.context.id}
          label={copy.context.label}
          title={copy.context.title}
          reduced={reduced}
          evidence={<Tour scene="context" caption={copy.context.tour.caption} alt={copy.context.tour.alt} />}
        >
          {copy.context.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Chapter>

        <Chapter
          id={copy.agencies.id}
          label={copy.agencies.label}
          title={copy.agencies.title}
          reduced={reduced}
          evidence={<Tour scene="agencies" caption={copy.agencies.tour.caption} alt={copy.agencies.tour.alt} />}
        >
          <p className="punchline">
            {copy.agencies.punchline} {copy.agencies.punchlineEmphasis}
          </p>
          {copy.agencies.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <a className="landing-link" href={docs}>
            {copy.agencies.docsLink}
          </a>
        </Chapter>

        <Chapter
          id={copy.permissions.id}
          label={copy.permissions.label}
          title={copy.permissions.title}
          reduced={reduced}
          evidence={<Tour scene="permissions" caption={copy.permissions.tour.caption} alt={copy.permissions.tour.alt} />}
        >
          <p>{copy.permissions.body}</p>
        </Chapter>

        <Chapter id={copy.cloud.id} label={copy.cloud.label} title={copy.cloud.title} reduced={reduced} evidence={<CloudDiagram />}>
          {copy.cloud.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <p className="soon">{copy.cloud.badge}</p>
          <a className="landing-link" href="mailto:contact@lilka.tech?subject=Lilka%20Cloud">
            {copy.cloud.notifyLink}
          </a>
        </Chapter>

        <section id={copy.download.id} className="measure closing">
          <h2>
            {copy.download.title} {copy.download.titleEmphasis}
          </h2>
          {cta}
        </section>
      </main>

      <footer className="measure landing-footer">
        <span>{copy.footer.copyright}</span>
        <a href={docs}>{copy.footer.documentation}</a>
        <a href={downloads.lilkaDownloadUrl}>macOS</a>
        <a href={downloads.lilkaWindowsDownloadUrl}>Windows</a>
        <a href="/privacy">{copy.footer.privacy}</a>
        <a href="/retention">{copy.footer.retention}</a>
        <a href="/terms">{copy.footer.terms}</a>
        <a href="/contribute">{copy.footer.contribute}</a>
        <a href="/contributors">{copy.footer.contributors}</a>
      </footer>
    </div>
  );
}
