import wordmark from '@brand/logo-wordmark.jpeg';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { landingCopy } from './copy/landing.en';
import { getWebsiteConfig } from './config';
import './landing.css';
import { landingMedia } from './landing-media';

const docs = 'https://github.com/Lilka-Tech/lilka#readme';
const ease = [0.16, 1, 0.3, 1] as const;
const copy = landingCopy;

function Reveal({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  const ref = useRef<HTMLElement>(null);
  const visible = useInView(ref, { margin: '-15% 0px', once: true });
  const reduced = useReducedMotion();
  return (
    <motion.section
      ref={ref}
      id={id}
      className={className}
      initial={false}
      animate={{
        opacity: visible || reduced ? 1 : 0,
        y: visible || reduced ? 0 : 24,
      }}
      transition={{ duration: reduced ? 0 : 0.6, ease }}
    >
      {children}
    </motion.section>
  );
}

function ProductTour({ slug, label, hero = false }: { slug: string; label: string; hero?: boolean }) {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const visible = useInView(ref, { margin: '100px 0px' });
  const media = landingMedia.find((item) => item.slug === slug);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!visible || paused || reduced) video.pause();
    else void video.play().catch(() => {});
  }, [visible, paused, reduced]);
  if (!media) throw new Error(`Unknown product tour asset: ${slug}`);
  return (
    <motion.figure
      className={`landing-capture${hero ? ' landing-capture-hero' : ''}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduced ? 0 : hero ? 0.8 : 0 }}
    >
      <div className="landing-media-stage">
        {failed || reduced ? (
          <picture>
            <source srcSet={`/assets/motion/${slug}.webp`} type="image/webp" />
            <img src={`/assets/motion/${slug}.png`} alt={label} width={2880} height={1800} />
          </picture>
        ) : (
          <video
            ref={ref}
            autoPlay
            muted
            loop
            playsInline
            preload={hero ? 'auto' : 'none'}
            aria-label={label}
            poster={`/assets/motion/${slug}.webp`}
            onError={() => setFailed(true)}
          >
            <source src={`/assets/motion/${slug}.mp4`} type="video/mp4" />
            <source src={`/assets/motion/${slug}.webm`} type="video/webm" />
            {label}
          </video>
        )}
        {!failed && !reduced && (
          <button className="motion-toggle" type="button" onClick={() => setPaused(!paused)} aria-label={`${paused ? 'Play' : 'Pause'} ${label}`}>
            {paused ? 'Play' : 'Pause'}
          </button>
        )}
      </div>
      <figcaption>{copy.tourCaption} · {label}</figcaption>
    </motion.figure>
  );
}

function Diagram({ slug, alt }: { slug: string; alt: string }) {
  return <img className="landing-diagram" src={`/assets/diagrams/${slug}.svg`} alt={alt} loading="lazy" />;
}

function Copy({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="landing-copy">
      <h2>{title}</h2>
      {children}
    </div>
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
      <header className="site-header">
        <nav className="landing-width landing-nav" aria-label="Main navigation">
          <a href="#top" aria-label="Lilka home">
            <img className="brand-wordmark" src={wordmark} alt="Lilka" />
          </a>
          <div>
            <a href={`#${copy.transparency.id}`}>{copy.nav.transparency}</a>
            <a href={`#${copy.sharing.id}`}>{copy.nav.sharing}</a>
            <a href={`#${copy.context.id}`}>{copy.nav.context}</a>
            <a href={`#${copy.agencies.id}`}>{copy.nav.agencies}</a>
          </div>
          {cta}
        </nav>
      </header>
      <main>
        <section id="top" className="landing-width landing-hero">
          <h1>{copy.hero.title}</h1>
          <p>{copy.hero.subtitle}</p>
          <div className="landing-actions">
            {cta}
            <a className="landing-link" href={`#${copy.transparency.id}`}>
              {copy.hero.ctaSecondary}
            </a>
          </div>
        </section>

        <Reveal id={copy.transparency.id} className="landing-width landing-row">
          <Copy title={copy.transparency.title}>
            {copy.transparency.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <p className="landing-callout">
              {copy.transparency.plugins.lead} <strong>{copy.transparency.plugins.emphasis}</strong>
            </p>
            <p>{copy.transparency.plugins.body}</p>
          </Copy>
          <ProductTour slug="section-04-visibility" label={copy.transparency.tourLabel} />
        </Reveal>

        <Reveal id={copy.sharing.id} className="landing-width landing-row landing-text-first">
          <Copy title={copy.sharing.title}>
            {copy.sharing.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </Copy>
          <Diagram slug="section-06-sharing" alt={copy.sharing.diagramAlt} />
        </Reveal>

        <Reveal id={copy.context.id} className="landing-width landing-row">
          <ProductTour slug="section-03-agencies" label={copy.context.tourLabel} />
          <Copy title={copy.context.title}>
            {copy.context.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </Copy>
        </Reveal>

        <Reveal id={copy.agencies.id} className="landing-width landing-row landing-text-first">
          <Copy title={copy.agencies.title}>
            <p className="landing-punchline">
              {copy.agencies.punchline}
              <br />
              <em>{copy.agencies.punchlineEmphasis}</em>
            </p>
            {copy.agencies.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <a className="landing-link" href={docs}>
              {copy.agencies.docsLink}
            </a>
          </Copy>
          <ProductTour slug="section-01-hero" label={copy.agencies.tourLabel} hero />
        </Reveal>

        <Reveal id={copy.permissions.id} className="landing-width landing-row">
          <ProductTour slug="section-05-permissions" label={copy.permissions.tourLabel} />
          <Copy title={copy.permissions.title}>
            <p>{copy.permissions.body}</p>
          </Copy>
        </Reveal>

        <Reveal id={copy.cloud.id} className="landing-width landing-centered">
          <Copy title={copy.cloud.title}>
            {copy.cloud.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <p className="landing-badge">{copy.cloud.badge}</p>
            <a className="landing-link" href="mailto:contact@lilka.tech?subject=Lilka%20Cloud">
              {copy.cloud.notifyLink}
            </a>
          </Copy>
          <Diagram slug="section-07-local-cloud" alt={copy.cloud.diagramAlt} />
        </Reveal>

        <Reveal id={copy.download.id} className="landing-width landing-closing">
          <h2>
            {copy.download.title}
            <br />
            <em>{copy.download.titleEmphasis}</em>
          </h2>
          {cta}
        </Reveal>
      </main>
      <footer className="landing-width landing-footer">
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
