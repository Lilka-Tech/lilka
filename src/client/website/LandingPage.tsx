import { ArrowRight, ArrowUpRight, Download, Layers, PlayCircle } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { BeyondCoreSection } from './components/BeyondCoreSection';
import { DownloadDialog, type PlatformId } from './components/DownloadDialog';
import { LilkaMark } from './components/LandingBrand';
import { AppScreenshot, HeroVisual } from './components/LandingVisuals';
import { LineUseCasesSection } from './components/LineUseCasesSection';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
import { getSiteCopy } from './copy';
import { localizePath, type WebsiteLocale } from './i18n/routing';
import './lilka-landing.css';

function preferredDownload(config: ReturnType<typeof getWebsiteConfig>): { id: PlatformId; url: string } {
  if (typeof navigator === 'undefined') return { id: 'mac', url: config.lilkaDownloadUrl };
  const platform = navigator.platform ?? '';
  const userAgent = navigator.userAgent ?? '';
  if (/Win/i.test(platform) || /Windows/i.test(userAgent)) return { id: 'windows', url: config.lilkaWindowsDownloadUrl };
  if (/Linux/i.test(platform) || /Linux/i.test(userAgent)) return { id: 'linux', url: config.lilkaLinuxDownloadUrl };
  return { id: 'mac', url: config.lilkaDownloadUrl };
}

function AnimatedHeading({ as: Tag, reduced, children }: { as: 'h1' | 'h2'; reduced: boolean; children: ReactNode }) {
  return <Tag className={['anim-text', reduced ? '' : 'is-animated'].filter(Boolean).join(' ')}>{children}</Tag>;
}

export function LandingPage({ locale = 'en' }: { locale?: WebsiteLocale }) {
  const copy = getSiteCopy(locale);
  const { landing, downloadModal } = copy;
  const downloads = getWebsiteConfig();
  const reduced = useReducedMotion();
  const download = preferredDownload(downloads);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);

  return (
    <div className={`site-shell landing lilka-landing${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale={locale} activeNav="product" onOpenDownloads={() => setDownloadModalOpen(true)} />

      <main>
        {/* 01 Hero — Total transparency, zero magic */}
        <section id={landing.hero.id} className="lk-hero">
          <div className="lk-shell lk-shell--hero lk-hero-grid">
            <div className="lk-hero-copy">
              <p className="lk-eyebrow">
                <span className="lk-eyebrow-dot" aria-hidden="true" />
                <span>{landing.hero.eyebrow}</span>
              </p>
              <AnimatedHeading as="h1" reduced={reduced}>
                {landing.hero.title}
              </AnimatedHeading>
              <p className="lk-hero-subtitle">{landing.hero.subtitle}</p>
              <div className="lk-hero-actions">
                <a className="lk-btn lk-btn--primary landing-cta-interactive" href={download.url}>
                  <LilkaMark size="sm" tone="dark" />
                  <span>{landing.hero.primaryCta}</span>
                </a>
                <a className="lk-btn lk-btn--secondary" href={`#${landing.lines.id}`}>
                  <PlayCircle className="lk-btn-icon" aria-hidden="true" />
                  <span>{landing.hero.secondaryCta}</span>
                </a>
              </div>
              <ul className="lk-hero-pillars" aria-label={landing.hero.pillarsAriaLabel}>
                {landing.hero.pillars.map((pillar) => (
                  <li key={pillar.title} className="lk-pillar-card">
                    <span className="lk-pillar-title">{pillar.title}</span>
                    <span className="lk-pillar-detail">{pillar.detail}</span>
                  </li>
                ))}
              </ul>
            </div>

            <HeroVisual alt={landing.hero.visualAlt} />
          </div>
        </section>

        {/* 02 Process as rules vs loose agent chat */}
        <section id={landing.process.id} className="lk-band">
          <div className="lk-shell">
            <div className="lk-section-head">
              <p className="lk-tag">
                <span className="lk-tag-dot" aria-hidden="true" />
                <span>{landing.process.tag}</span>
              </p>
              <div className="chapter-body">
                <AnimatedHeading as="h2" reduced={reduced}>
                  {landing.process.title}
                </AnimatedHeading>
                {landing.process.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </div>

            <section className="lk-compare-wrap" aria-labelledby="lk-process-table-caption">
              <table className="lk-compare-table">
                <caption id="lk-process-table-caption" className="visually-hidden">
                  {landing.process.tableCaption}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{landing.process.axisHeader}</th>
                    <th scope="col">{landing.process.looseHeader}</th>
                    <th scope="col">{landing.process.lineHeader}</th>
                  </tr>
                </thead>
                <tbody>
                  {landing.process.rows.map((row) => (
                    <tr key={row.axis}>
                      <th scope="row">{row.axis}</th>
                      <td className="lk-compare-muted" data-label={landing.process.looseHeader}>
                        {row.loose}
                      </td>
                      <td className="lk-compare-explicit" data-label={landing.process.lineHeader}>
                        {row.line}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <div className="lk-concepts-grid">
              {landing.process.concepts.map((concept) => (
                <article key={concept.title} className="lk-card">
                  <h3>{concept.mono ? <code>{concept.title}</code> : concept.title}</h3>
                  <p>{concept.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 03 Lines in practice (2 real engineering flows + Workflow screenshot) */}
        <LineUseCasesSection linesCopy={landing.lines} reduced={reduced} />

        {/* 04 Shared harness in Git, zero agent lock-in */}
        <section id={landing.harness.id} className="lk-band">
          <div className="lk-shell">
            <div className="lk-section-head">
              <p className="lk-tag">
                <span className="lk-tag-dot" aria-hidden="true" />
                <span>{landing.harness.tag}</span>
              </p>
              <div className="chapter-body">
                <AnimatedHeading as="h2" reduced={reduced}>
                  {landing.harness.title}
                </AnimatedHeading>
                {landing.harness.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </div>

            <div className="lk-concepts-grid lk-harness-pillars">
              {landing.harness.pillars.map((pillar) => (
                <article key={pillar.title} className="lk-card">
                  <code className="lk-feature-code">{pillar.code}</code>
                  <h3>{pillar.title}</h3>
                  <p>{pillar.detail}</p>
                </article>
              ))}
            </div>

            <div className="lk-dual-visual-grid">
              <figure className="lk-visual">
                <AppScreenshot assetKey="hooks" alt={landing.harness.hooksAlt} caption={landing.harness.hooksCaption} />
              </figure>
              <figure className="lk-visual">
                <AppScreenshot assetKey="gitDiff" alt={landing.harness.gitAlt} caption={landing.harness.gitCaption} />
              </figure>
            </div>
          </div>
        </section>

        {/* 05 Beyond the core (progressive 4-tab showcase) */}
        <BeyondCoreSection beyondCopy={landing.beyond} reduced={reduced} />

        {/* 06 Research & papers bridge */}
        <section id={landing.research.id} className="lk-band lk-research-band">
          <div className="lk-shell">
            <div className="lk-research-head">
              <div>
                <p className="lk-tag">
                  <span className="lk-tag-dot" aria-hidden="true" />
                  <span>{landing.research.tag}</span>
                </p>
                <AnimatedHeading as="h2" reduced={reduced}>
                  {landing.research.title}
                </AnimatedHeading>
                <p className="lk-research-summary">{landing.research.summary}</p>
              </div>
              <Link className="lk-btn lk-btn--secondary" to={localizePath('/papers', locale)}>
                <span>{landing.research.cta}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            <div className="lk-research-grid">
              {landing.research.cards.map((card) => (
                <Link key={card.slug} to={localizePath(`/papers/${card.slug}`, locale)} className="lk-research-card">
                  <div className="lk-research-meta">
                    <span className="lk-flow-badge">{card.category}</span>
                    <span className="lk-optional-badge">{card.status}</span>
                  </div>
                  <h3>{card.title}</h3>
                  <p>{card.excerpt}</p>
                </Link>
              ))}
            </div>
            <p className="lk-research-note">{landing.research.note}</p>
          </div>
        </section>

        {/* 07 Download — honest Developer Preview */}
        <section id={landing.download.id} className="lk-band lk-closing">
          <div className="lk-shell lk-closing-inner">
            <p className="lk-tag">
              <span className="lk-tag-dot" aria-hidden="true" />
              <span>{landing.download.tag}</span>
            </p>
            <div className="chapter-body">
              <AnimatedHeading as="h2" reduced={reduced}>
                {landing.download.title}
              </AnimatedHeading>
              <p className="lk-closing-lead">{landing.download.body}</p>
            </div>
            <div className="lk-closing-actions">
              <a className="lk-btn lk-btn--primary landing-cta-interactive" href={download.url}>
                <Download size={15} aria-hidden="true" />
                <span>{landing.download.button}</span>
              </a>
              <a className="lk-btn lk-btn--secondary" href={landing.download.docsUrl} rel="noreferrer">
                <span>{landing.download.docsButton}</span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
              <button type="button" className="lk-btn lk-btn--ghost" onClick={() => setDownloadModalOpen(true)}>
                <Layers size={14} aria-hidden="true" />
                <span>{landing.download.platformsButton}</span>
              </button>
            </div>
            <nav className="lk-closing-platforms" aria-label={copy.nav.allPlatforms}>
              <a href={downloads.lilkaDownloadUrl}>
                {downloadModal.platforms.mac.name} ({downloadModal.platforms.mac.arch})
              </a>
              <span aria-hidden="true">·</span>
              <a href={downloads.lilkaWindowsDownloadUrl}>
                {downloadModal.platforms.windows.name} ({downloadModal.platforms.windows.arch})
              </a>
              <span aria-hidden="true">·</span>
              <a href={downloads.lilkaLinuxDownloadUrl}>
                {downloadModal.platforms.linux.name} ({downloadModal.platforms.linux.arch})
              </a>
            </nav>
            <p className="lk-preview-note">{landing.download.previewNote}</p>
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
      <DownloadDialog open={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} downloads={downloads} recommended={download.id} locale={locale} />
    </div>
  );
}
