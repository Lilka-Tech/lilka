import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { getWebsiteConfig } from './config';
import { landingCopy } from './copy/landing.en';
import { runLedger } from './copy/run-ledger.generated';
import './landing.css';
import { type TourScene, tourAsset, tourFrame } from './landing-media';

const docs = 'https://github.com/Lilka-Tech/lilka#readme';
const copy = landingCopy;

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

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

/** A screencast of the real app. Plays muted while visible; the poster stands in when motion is reduced. */
function Tour({ scene, caption, alt }: { scene: TourScene; caption: string; alt: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const near = useNearViewport(video);
  const reduced = usePrefersReducedMotion();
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

const ledgerPlaybackMs = 2600;
const ledgerVisibleRows = 8;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const millis = (ms: number) => `${ms} ms`;

/**
 * The hero's evidence: the real tool trail of the demo run. Rows appear in the order and relative
 * timing the agent produced them (compressed to a few seconds); the verdict follows.
 */
function RunLedger() {
  const { verdict, totalSeconds, agent, project, title } = runLedger;
  const calls = runLedger.calls.slice(0, ledgerVisibleRows);
  const rest = runLedger.calls.slice(ledgerVisibleRows);
  const span = Math.max(calls.at(-1)?.offsetMs ?? 1, 1) - (calls[0]?.offsetMs ?? 0);
  return (
    <section className="ledger" aria-label={copy.hero.ledger.heading}>
      <header className="ledger-head">
        <span className="ledger-agent">{agent}</span>
        <span className="ledger-project">{project}</span>
        <p className="ledger-title">{title}</p>
      </header>
      <table className="ledger-table">
        <thead>
          <tr>
            <th scope="col">{copy.hero.ledger.columns.time}</th>
            <th scope="col">{copy.hero.ledger.columns.tool}</th>
            <th scope="col">{copy.hero.ledger.columns.duration}</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((call) => (
            <tr
              key={`${call.tool}-${call.offsetMs}`}
              className="ledger-row"
              style={{ '--delay': `${Math.round(((call.offsetMs - calls[0].offsetMs) / span) * ledgerPlaybackMs)}ms` } as CSSProperties}
            >
              <td>{seconds(call.offsetMs)}</td>
              <td>
                <span className={`ledger-status${call.ok ? '' : ' is-error'}`} aria-hidden="true" />
                {call.tool}
                <span className="visually-hidden">{call.ok ? ' completed' : ' failed'}</span>
              </td>
              <td>{millis(call.durationMs)}</td>
            </tr>
          ))}
          {rest.length > 0 && (
            <tr className="ledger-row ledger-more" style={{ '--delay': `${ledgerPlaybackMs + 120}ms` } as CSSProperties}>
              <td colSpan={3}>
                {copy.hero.ledger.more(
                  rest.length,
                  rest.every((call) => call.ok),
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <footer className="ledger-foot" style={{ '--delay': `${ledgerPlaybackMs + 360}ms` } as CSSProperties}>
        <p className="ledger-summary">{copy.hero.ledger.summary(runLedger.calls.length, totalSeconds)}</p>
        <p className="ledger-verdict">
          <strong>{copy.hero.ledger.verdictLabel}</strong> {verdict}
        </p>
      </footer>
    </section>
  );
}

/** A chapter of the argument: a running label in the margin, the statement and its evidence beside it. */
function Chapter({ id, label, children, evidence }: { id: string; label: string; children: ReactNode; evidence?: ReactNode }) {
  return (
    <section id={id} className="chapter">
      <div className="measure chapter-grid">
        <a className="chapter-label" href={`#${id}`}>
          {label}
        </a>
        <div className="chapter-body">{children}</div>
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
  const download = typeof navigator !== 'undefined' && /Win/i.test(navigator.platform) ? downloads.lilkaWindowsDownloadUrl : downloads.lilkaDownloadUrl;
  const cta = (
    <a className="landing-button" href={download}>
      {copy.download.button}
    </a>
  );

  return (
    <div className="site-shell landing">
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
            <h1>{copy.hero.title}</h1>
            <p className="hero-lede">{copy.hero.subtitle}</p>
            <div className="hero-actions">
              {cta}
              <a className="landing-link" href={`#${copy.transparency.id}`}>
                {copy.hero.ctaSecondary}
              </a>
            </div>
          </div>
          <RunLedger />
        </section>

        <Chapter
          id={copy.transparency.id}
          label={copy.transparency.label}
          evidence={<Tour scene="transparency" caption={copy.transparency.tour.caption} alt={copy.transparency.tour.alt} />}
        >
          <h2>{copy.transparency.title}</h2>
          {copy.transparency.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <p>
            <strong>{copy.transparency.plugins.lead}</strong> {copy.transparency.plugins.emphasis}
          </p>
          <p>{copy.transparency.plugins.body}</p>
        </Chapter>

        <Chapter id={copy.sharing.id} label={copy.sharing.label} evidence={<SharingDiagram />}>
          <h2>{copy.sharing.title}</h2>
          {copy.sharing.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Chapter>

        <Chapter
          id={copy.context.id}
          label={copy.context.label}
          evidence={<Tour scene="context" caption={copy.context.tour.caption} alt={copy.context.tour.alt} />}
        >
          <h2>{copy.context.title}</h2>
          {copy.context.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Chapter>

        <Chapter
          id={copy.agencies.id}
          label={copy.agencies.label}
          evidence={<Tour scene="agencies" caption={copy.agencies.tour.caption} alt={copy.agencies.tour.alt} />}
        >
          <h2>{copy.agencies.title}</h2>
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
          evidence={<Tour scene="permissions" caption={copy.permissions.tour.caption} alt={copy.permissions.tour.alt} />}
        >
          <h2>{copy.permissions.title}</h2>
          <p>{copy.permissions.body}</p>
        </Chapter>

        <Chapter id={copy.cloud.id} label={copy.cloud.label} evidence={<CloudDiagram />}>
          <h2>{copy.cloud.title}</h2>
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
