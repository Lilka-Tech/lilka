import {
  AlertTriangle,
  ArrowUpRight,
  Database,
  Download,
  FileCode2,
  GitPullRequest,
  Layers,
  Menu,
  PlayCircle,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { DownloadDialog, type PlatformId } from './components/DownloadDialog';
import { LilkaMark, LilkaWordmark } from './components/LandingBrand';
import { DotagentsVisual, HeroVisual, LinesStationsVisual, ToolsVisual, TransparencyVisual } from './components/LandingVisuals';
import { LineUseCasesSection } from './components/LineUseCasesSection';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getWebsiteConfig } from './config';
import { landingCopy } from './copy/landing.pt';
import './lilka-landing.css';

const copy = landingCopy;

function preferredDownload(config: ReturnType<typeof getWebsiteConfig>): { id: PlatformId; url: string; label: string } {
  if (typeof navigator === 'undefined') return { id: 'mac', url: config.lilkaDownloadUrl, label: 'macOS' };
  const platform = navigator.platform ?? '';
  const userAgent = navigator.userAgent ?? '';
  if (/Win/i.test(platform) || /Windows/i.test(userAgent)) return { id: 'windows', url: config.lilkaWindowsDownloadUrl, label: 'Windows' };
  if (/Linux/i.test(platform) || /Linux/i.test(userAgent)) return { id: 'linux', url: config.lilkaLinuxDownloadUrl, label: 'Linux' };
  return { id: 'mac', url: config.lilkaDownloadUrl, label: 'macOS' };
}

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

function ToolHighlightIcon({ id }: { id: (typeof copy.tools.highlights)[number]['id'] }) {
  if (id === 'file-edit') return <FileCode2 aria-hidden="true" />;
  if (id === 'station-perms') return <SlidersHorizontal aria-hidden="true" />;
  return <AlertTriangle aria-hidden="true" />;
}

function UseCaseIcon({ id }: { id: (typeof copy.useCases.items)[number]['id'] }) {
  if (id === 'pr-review') return <GitPullRequest aria-hidden="true" />;
  if (id === 'feature-delivery') return <Rocket aria-hidden="true" />;
  if (id === 'security-audit') return <ShieldCheck aria-hidden="true" />;
  return <Database aria-hidden="true" />;
}

const navItems = [
  { href: `#${copy.hero.id}`, label: copy.nav.product },
  { href: `#${copy.features.id}`, label: copy.nav.features },
  { href: `#${copy.lines.id}`, label: copy.nav.lines },
  { href: `#${copy.tools.id}`, label: copy.nav.tools },
  { href: `#${copy.dotagents.id}`, label: copy.nav.dotagents },
  { href: '/papers', label: copy.nav.papers },
] as const;

export function LandingPage() {
  const downloads = getWebsiteConfig();
  const reduced = useReducedMotion();
  const download = preferredDownload(downloads);
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);

  return (
    <div className={`site-shell landing lilka-landing${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />

      {/* 1. Header */}
      <header className="landing-header">
        <nav className="lk-shell lk-nav" aria-label="Main navigation">
          <LilkaWordmark href="/" />

          <div className="landing-nav-links">
            {navItems.map((item) => (
              <a key={item.href} href={item.href}>
                {item.label}
              </a>
            ))}
          </div>

          <div className="lk-nav-actions">
            <a className="lk-btn lk-btn--nav landing-cta-interactive" href={download.url}>
              <span>{copy.nav.download}</span>
            </a>
            <button
              type="button"
              className="lk-menu-toggle"
              aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
            </button>
          </div>
        </nav>

        <div className={`lk-mobile-drawer${menuOpen ? ' is-open' : ''}`}>
          <div className="lk-mobile-drawer-card">
            {navItems.map((item) => (
              <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>
                <span>{item.label}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            ))}
            <button
              type="button"
              className="lk-btn lk-btn--primary lk-mobile-drawer-cta"
              onClick={() => {
                setMenuOpen(false);
                setDownloadModalOpen(true);
              }}
            >
              <Download size={15} aria-hidden="true" />
              <span>{copy.download.platformsButton}</span>
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* 2. Hero */}
        <section id={copy.hero.id} className="lk-hero">
          <div className="lk-shell lk-shell--hero lk-hero-grid">
            <div className="lk-hero-copy">
              <p className="lk-eyebrow">
                <span className="lk-eyebrow-dot" aria-hidden="true" />
                <span>{copy.hero.eyebrow}</span>
              </p>
              <AnimatedText as="h1" reduced={reduced}>
                {copy.hero.title}
              </AnimatedText>
              <p className="lk-hero-subtitle">{copy.hero.subtitle}</p>
              <div className="lk-hero-actions">
                <a className="lk-btn lk-btn--primary landing-cta-interactive" href={`#${copy.features.id}`}>
                  <LilkaMark size="sm" tone="dark" />
                  <span>{copy.hero.primaryCta}</span>
                </a>
                <a className="lk-btn lk-btn--secondary" href={`#${copy.lines.id}`}>
                  <PlayCircle className="lk-btn-icon" aria-hidden="true" />
                  <span>{copy.hero.secondaryCta}</span>
                </a>
              </div>
              <ul className="lk-hero-pillars" aria-label="Pilares do Lilka">
                {copy.hero.pillars.map((pillar) => (
                  <li key={pillar.title} className="lk-pillar-card">
                    <span className="lk-pillar-title">{pillar.title}</span>
                    <span className="lk-pillar-detail">{pillar.detail}</span>
                  </li>
                ))}
              </ul>
            </div>

            <HeroVisual />
          </div>
        </section>

        {/* 3. 5 Core Features */}
        <section id={copy.features.id} className="lk-band">
          <div className="lk-shell">
            <div className="lk-section-head">
              <p className="lk-tag">
                <span className="lk-tag-dot" aria-hidden="true" />
                <span>{copy.features.tag}</span>
              </p>
              <div className="chapter-body">
                <AnimatedText as="h2" reduced={reduced}>
                  {copy.features.title}
                </AnimatedText>
                <p>{copy.features.subtitle}</p>
              </div>
            </div>

            <ol className="lk-features-list">
              {copy.features.items.map((item) => (
                <li key={item.index} className="lk-feature-row">
                  <span className="lk-feature-num">{item.index}</span>
                  <h3 className="lk-feature-title">{item.title}</h3>
                  <code className="lk-feature-code">{item.code}</code>
                  <p className="lk-feature-desc">{item.description}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 4. Transparência Total */}
        <section id={copy.transparency.id} className="lk-band">
          <div className="lk-shell lk-split">
            <div className="lk-split-cell lk-split-cell--left">
              <TransparencyVisual />
            </div>
            <div className="lk-split-cell lk-split-cell--right">
              <div className="lk-split-copy">
                <p className="lk-tag">
                  <span className="lk-tag-dot" aria-hidden="true" />
                  <span>{copy.transparency.tag}</span>
                </p>
                <div className="chapter-body">
                  <AnimatedText as="h2" reduced={reduced}>
                    {copy.transparency.title}
                  </AnimatedText>
                  {copy.transparency.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
                <div className="lk-detail-grid">
                  {copy.transparency.details.map((detail) => (
                    <article key={detail.title} className="lk-detail-card">
                      <h3>{detail.title}</h3>
                      <p>{detail.description}</p>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Tools Dinâmicas & Hooks Explícitos */}
        <section id={copy.tools.id} className="lk-band">
          <div className="lk-shell lk-split lk-split--reverse">
            <div className="lk-split-cell lk-split-cell--left">
              <div className="lk-split-copy">
                <p className="lk-tag">
                  <span className="lk-tag-dot" aria-hidden="true" />
                  <span>{copy.tools.tag}</span>
                </p>
                <div className="chapter-body">
                  <AnimatedText as="h2" reduced={reduced}>
                    {copy.tools.title}
                  </AnimatedText>
                  {copy.tools.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
                <ul className="lk-highlights">
                  {copy.tools.highlights.map((item) => (
                    <li key={item.id} className="lk-highlight-card">
                      <span className="lk-highlight-icon">
                        <ToolHighlightIcon id={item.id} />
                      </span>
                      <div className="lk-highlight-text">
                        <strong>{item.label}</strong>
                        <span>{item.detail}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="lk-split-cell lk-split-cell--right">
              <ToolsVisual />
            </div>
          </div>
        </section>

        {/* 6. Lines & Stations em Ciclo Fechado */}
        <section id={copy.lines.id} className="lk-band lk-lines-section">
          <div className="lk-shell">
            <div className="lk-center-head">
              <p className="lk-tag">
                <span className="lk-tag-dot" aria-hidden="true" />
                <span>{copy.lines.tag}</span>
              </p>
              <div className="chapter-body">
                <AnimatedText as="h2" reduced={reduced}>
                  {copy.lines.title}
                </AnimatedText>
                <p>{copy.lines.subtitle}</p>
              </div>
            </div>

            <LinesStationsVisual />

            <div className="lk-concepts-grid">
              {copy.lines.concepts.map((concept) => (
                <article key={concept.title} className="lk-card">
                  <h3>{concept.mono ? <code>{concept.title}</code> : concept.title}</h3>
                  <p>{concept.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Casos de Uso 2x2 + Tabela Sem Mágica */}
        <section id={copy.useCases.id} className="lk-band lk-usecases-section">
          <div className="lk-shell">
            <div className="lk-usecases-grid">
              <div className="lk-usecases-head">
                <p className="lk-tag">
                  <span className="lk-tag-dot" aria-hidden="true" />
                  <span>{copy.useCases.tag}</span>
                </p>
                <div className="chapter-body">
                  <AnimatedText as="h2" reduced={reduced}>
                    {copy.useCases.title}
                  </AnimatedText>
                  <p className="lk-usecases-lead">{copy.useCases.lead}</p>
                </div>
              </div>

              <div className="lk-bento">
                {copy.useCases.items.map((item) => (
                  <article key={item.id} className="lk-usecase-card">
                    <span className="lk-usecase-icon">
                      <UseCaseIcon id={item.id} />
                    </span>
                    <div className="lk-usecase-body">
                      <h3>{item.title}</h3>
                      <p>{item.description}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            <div className="lk-nomagic-block">
              <p className="lk-tag">
                <span className="lk-tag-dot" aria-hidden="true" />
                <span>{copy.useCases.noMagic.tag}</span>
              </p>
              <h3 className="lk-nomagic-title">{copy.useCases.noMagic.title}</h3>
              <div className="lk-compare-wrap">
                <table className="lk-compare-table">
                  <thead>
                    <tr>
                      <th scope="col">Camada</th>
                      <th scope="col">{copy.useCases.noMagic.blackBoxHeader}</th>
                      <th scope="col">{copy.useCases.noMagic.explicitHeader}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {copy.useCases.noMagic.rows.map((row) => (
                      <tr key={row.axis}>
                        <th scope="row">{row.axis}</th>
                        <td className="lk-compare-muted">{row.blackBox}</td>
                        <td className="lk-compare-explicit">{row.explicit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* 6B. Lines na Prática (2-tab switcher) */}
        <LineUseCasesSection reduced={reduced} />

        {/* 8. Compartilhamento de Harness via Git (zero árvore .agents/) */}
        <section id={copy.dotagents.id} className="lk-band">
          <div className="lk-shell lk-split">
            <div className="lk-split-cell lk-split-cell--left">
              <DotagentsVisual />
            </div>
            <div className="lk-split-cell lk-split-cell--right">
              <div className="lk-split-copy">
                <p className="lk-tag">
                  <span className="lk-tag-dot" aria-hidden="true" />
                  <span>{copy.dotagents.tag}</span>
                </p>
                <div className="chapter-body">
                  <AnimatedText as="h2" reduced={reduced}>
                    {copy.dotagents.title}
                  </AnimatedText>
                  {copy.dotagents.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>
                <ul className="lk-pills" aria-label="Atributos do compartilhamento via Git">
                  {copy.dotagents.pills.map((pill) => (
                    <li key={pill}>{pill}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* 9. CTA Final */}
        <section id={copy.download.id} className="lk-band lk-closing">
          <div className="lk-shell lk-closing-inner">
            <p className="lk-tag">
              <span className="lk-tag-dot" aria-hidden="true" />
              <span>{copy.download.tag}</span>
            </p>
            <div className="chapter-body">
              <AnimatedText as="h2" reduced={reduced}>
                {copy.download.title}
              </AnimatedText>
              <p className="lk-closing-lead">{copy.download.body}</p>
            </div>
            <div className="lk-closing-actions">
              <a className="lk-btn lk-btn--primary landing-cta-interactive" href={download.url}>
                <Download size={15} aria-hidden="true" />
                <span>{copy.download.button}</span>
              </a>
              <a className="lk-btn lk-btn--secondary" href={copy.download.docsUrl} rel="noreferrer">
                <span>{copy.download.docsButton}</span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
              <button type="button" className="lk-btn lk-btn--ghost" onClick={() => setDownloadModalOpen(true)}>
                <Layers size={14} aria-hidden="true" />
                <span>{copy.download.platformsButton}</span>
              </button>
            </div>
            <nav className="lk-closing-platforms" aria-label="Downloads diretos por sistema operacional">
              <a href={downloads.lilkaDownloadUrl}>
                {copy.download.platforms.mac.name} ({copy.download.platforms.mac.arch})
              </a>
              <span aria-hidden="true">·</span>
              <a href={downloads.lilkaWindowsDownloadUrl}>
                {copy.download.platforms.windows.name} ({copy.download.platforms.windows.arch})
              </a>
              <span aria-hidden="true">·</span>
              <a href={downloads.lilkaLinuxDownloadUrl}>
                {copy.download.platforms.linux.name} ({copy.download.platforms.linux.arch})
              </a>
            </nav>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="lk-shell lk-footer-inner">
          <div className="lk-footer-main">
            <div className="lk-footer-left">
              <LilkaWordmark href="/" compact />
              <span className="lk-footer-copy">{copy.footer.copyright}</span>
            </div>
            <div className="lk-footer-right">
              <a href={copy.footer.githubUrl} rel="noreferrer">
                {copy.footer.github}
              </a>
              <span className="lk-footer-dot" aria-hidden="true">
                ·
              </span>
              <a href={copy.footer.docsUrl} rel="noreferrer">
                {copy.footer.docs}
              </a>
              <span className="lk-footer-dot" aria-hidden="true">
                ·
              </span>
              <a href={copy.footer.changelogUrl} rel="noreferrer">
                {copy.footer.changelog}
              </a>
              <span className="lk-footer-dot" aria-hidden="true">
                ·
              </span>
              <span className="lk-footer-version">{copy.footer.version}</span>
            </div>
          </div>

          <nav className="lk-footer-legal" aria-label="Links institucionais e legais">
            <a href="/company">{copy.footer.legal.company}</a>
            <a href="/papers">{copy.footer.legal.papers}</a>
            <a href="/security">{copy.footer.legal.security}</a>
            <a href="/privacy">{copy.footer.legal.privacy}</a>
            <a href="/retention">{copy.footer.legal.retention}</a>
            <a href="/terms">{copy.footer.legal.terms}</a>
            <a href="/contribute">{copy.footer.legal.contribute}</a>
            <a href="/contributors">{copy.footer.legal.contributors}</a>
          </nav>
        </div>
      </footer>

      <DownloadDialog open={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} downloads={downloads} recommended={download.id} />
    </div>
  );
}
