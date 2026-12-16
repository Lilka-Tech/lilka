import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
import { landingCopy } from './copy/landing.pt';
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
 * Editorial section with a clear reading column and alternating real product media.
 * Keeps `.chapter-body` around the animated `<h2>` so typography rhythm and motion hooks stay consistent.
 */
function Section({
  id,
  kicker,
  title,
  reduced,
  media,
  side = 'right',
  wide = false,
  full = false,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  reduced: boolean;
  media?: ReactNode;
  side?: 'left' | 'right';
  wide?: boolean;
  full?: boolean;
  children: ReactNode;
}) {
  const layoutClass = full ? ' is-full' : media ? '' : ' is-textonly';
  return (
    <section id={id} className={`editorial${layoutClass}${wide ? ' is-wide' : ''} side-${side}`}>
      <div className="measure-wide editorial-grid">
        <div className="editorial-text">
          <p className="editorial-kicker">{kicker}</p>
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

/** Compact agency process flow showing explicit stages, roles, and the review return loop. */
function AgencyFlowDiagram() {
  const { label, steps, loopNote } = copy.agencies.flow;
  return (
    <figure className="agency-flow" aria-label={label}>
      <div className="agency-flow-head">
        <span className="agency-flow-title">{label}</span>
        <span className="agency-flow-meta">5 etapas · 1 gate de revisão</span>
      </div>
      <ol className="agency-flow-steps">
        {steps.map((item) => (
          <li key={item.step} className={`agency-step${'isGate' in item && item.isGate ? ' is-gate' : ''}`}>
            <span className="agency-step-num">{item.step}</span>
            <strong className="agency-step-name">{item.name}</strong>
            <span className="agency-step-role">{item.role}</span>
            <span className="agency-step-note">{item.note}</span>
          </li>
        ))}
      </ol>
      <figcaption className="agency-flow-loop">
        <span className="agency-loop-badge" aria-hidden="true">
          ↺ Revisão → Execução
        </span>
        <span>{loopNote}</span>
      </figcaption>
    </figure>
  );
}

/** Clean directory tree comparing shared `.agents/` in Git vs personal `~/.agents/` on the machine. */
function DotagentsDiagram() {
  const { shared, local, caption } = copy.dotagents.trees;
  return (
    <figure className="diagram diagram-dotagents">
      <div className="dotagents-grid">
        <div className="dotagents-pane is-shared">
          <div className="dotagents-pane-head">
            <code className="dotagents-root">{shared.root}</code>
            <span className="dotagents-badge is-shared">{shared.badge}</span>
          </div>
          <p className="dotagents-pane-note">{shared.note}</p>
          <ul className="dotagents-list">
            {shared.entries.map((entry) => (
              <li key={entry.path}>
                <code>{entry.path}</code>
                <span>{entry.desc}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="dotagents-pane is-local">
          <div className="dotagents-pane-head">
            <code className="dotagents-root">{local.root}</code>
            <span className="dotagents-badge">{local.badge}</span>
          </div>
          <p className="dotagents-pane-note">{local.note}</p>
          <ul className="dotagents-list">
            {local.entries.map((entry) => (
              <li key={entry.path}>
                <code>{entry.path}</code>
                <span>{entry.desc}</span>
              </li>
            ))}
          </ul>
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
          { href: `#${copy.pillars.id}`, label: copy.nav.pillars },
          { href: `#${copy.context.id}`, label: copy.nav.context },
          { href: `#${copy.agencies.id}`, label: copy.nav.agencies },
          { href: `#${copy.tools.id}`, label: copy.nav.tools },
          { href: `#${copy.dotagents.id}`, label: copy.nav.dotagents },
          { href: '/security', label: copy.nav.security },
        ]}
        cta={cta}
      />

      <main>
        {/* Seção 1 — Hero: Posicionamento Direto + Alfinetada Inicial */}
        <section id={copy.hero.id} className="measure-wide hero">
          <div className="hero-grid">
            <div className="hero-statement">
              <p className="hero-eyebrow">{copy.hero.eyebrow}</p>
              <AnimatedText as="h1" reduced={reduced}>
                {copy.hero.title}
              </AnimatedText>
              <p className="hero-lede">{copy.hero.subtitle}</p>
              <p className="hero-jab">{copy.hero.jab}</p>
              <div className="hero-actions">
                {cta}
                <a className="landing-link" href={`#${copy.pillars.id}`}>
                  {copy.hero.ctaSecondary}
                </a>
              </div>
            </div>
            <figure className="hero-screenshot">
              <div className="hero-shot-frame">
                <img src={copy.hero.screenshot.src} alt={copy.hero.screenshot.alt} width={tourFrame.width} height={tourFrame.height} />
              </div>
              <figcaption>{copy.hero.screenshot.caption}</figcaption>
            </figure>
          </div>
        </section>

        {/* Seção 2 — Clareza, Controle e Simplicidade (A Proposta Central) */}
        <Section
          id={copy.pillars.id}
          kicker={copy.pillars.label}
          title={copy.pillars.title}
          reduced={reduced}
          wide
          side="right"
          media={<Tour scene="permissions" caption={copy.pillars.tour.caption} alt={copy.pillars.tour.alt} />}
        >
          <p>{copy.pillars.lead}</p>
          <dl className="pillars-list">
            {copy.pillars.items.map((item) => (
              <div key={item.name} className="pillar-item">
                <dt>{item.name}</dt>
                <dd>{item.body}</dd>
              </div>
            ))}
          </dl>
          <aside className="contrast-strip" aria-label="Contraste com concorrentes">
            <div className="contrast-col">
              <span className="contrast-label">{copy.pillars.contrast.competitorLabel}</span>
              <p>{copy.pillars.contrast.competitorBody}</p>
            </div>
            <div className="contrast-col is-lilka">
              <span className="contrast-label">{copy.pillars.contrast.lilkaLabel}</span>
              <p>{copy.pillars.contrast.lilkaBody}</p>
            </div>
          </aside>
        </Section>

        {/* Seção 3 — Context Switch e Personalização Explícita dos Agentes */}
        <Section
          id={copy.context.id}
          kicker={copy.context.label}
          title={copy.context.title}
          reduced={reduced}
          wide
          side="left"
          media={
            <div className="media-stack">
              <Tour scene="context" caption={copy.context.tour.caption} alt={copy.context.tour.alt} />
              <figure className="shot">
                <img src={copy.context.agentShot.src} alt={copy.context.agentShot.alt} loading="lazy" />
                <figcaption>{copy.context.agentShot.caption}</figcaption>
              </figure>
            </div>
          }
        >
          <p>{copy.context.lead}</p>
          <dl className="facets single-col">
            {copy.context.highlights.map((item) => (
              <div key={item.name} className="facet">
                <dt>{item.name}</dt>
                <dd>{item.body}</dd>
              </div>
            ))}
          </dl>
        </Section>

        {/* Seção 4 — Agências: Processos Definidos e Autônomos */}
        <Section
          id={copy.agencies.id}
          kicker={copy.agencies.label}
          title={copy.agencies.title}
          reduced={reduced}
          wide
          side="right"
          media={
            <div className="media-stack">
              <AgencyFlowDiagram />
              <Tour scene="agencies" caption={copy.agencies.tour.caption} alt={copy.agencies.tour.alt} />
            </div>
          }
        >
          <p className="punchline">“{copy.agencies.jab}”</p>
          {copy.agencies.points.map((point) => (
            <p key={point}>{point}</p>
          ))}
        </Section>

        {/* Seção 5 — Clareza nas Tools, Mecanismos e Integrações (Discovery em Escala Mínima) */}
        <Section
          id={copy.tools.id}
          kicker={copy.tools.label}
          title={copy.tools.title}
          reduced={reduced}
          wide
          side="left"
          media={<Tour scene="transparency" caption={copy.tools.tour.caption} alt={copy.tools.tour.alt} />}
        >
          <dl className="facets single-col">
            {copy.tools.items.map((item) => (
              <div key={item.name} className="facet">
                <dt>{item.name}</dt>
                <dd>{item.body}</dd>
              </div>
            ))}
          </dl>
          <p className="subtle-note">{copy.tools.discoveryNote}</p>
        </Section>

        {/* Seção 6 — Padrão dotagents (.agents/ e ~/.agents/) */}
        <Section
          id={copy.dotagents.id}
          kicker={copy.dotagents.label}
          title={copy.dotagents.title}
          reduced={reduced}
          wide
          side="right"
          media={<DotagentsDiagram />}
        >
          {copy.dotagents.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </Section>

        {/* Seção 7 — "GrokBot & Concorrentes": Comparativo Rápido e Sem Levar a Sério Demais */}
        <Section id={copy.compare.id} kicker={copy.compare.label} title={copy.compare.title} reduced={reduced} full>
          <p className="compare-lead">{copy.compare.lead}</p>
          <div className="compare-grid">
            {copy.compare.rows.map((row) => (
              <article key={row.name} className={`compare-card${row.highlight ? ' is-lilka' : ''}`}>
                <h3>{row.name}</h3>
                <p>{row.verdict}</p>
                <ul className="compare-tags">
                  {row.tags.map((tag) => (
                    <li key={tag}>{tag}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </Section>

        {/* Seção 8 — Rodapé: Local-First, Transparência e Chamada Final */}
        <section id={copy.download.id} className="measure closing">
          <p className="editorial-kicker">{copy.download.label}</p>
          <h2>{copy.download.title}</h2>
          <p className="closing-note">{copy.download.body}</p>
          <div className="closing-actions">
            {cta}
            <a className="landing-link" href="/security">
              {copy.download.securityLink}
            </a>
          </div>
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

      <SiteFooter labels={copy.footer} />
    </div>
  );
}
