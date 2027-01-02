import { ArrowUpRight, Download, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getWebsiteConfig } from '../config';
import { getSiteCopy } from '../copy';
import { localizePath, switchLocalePath, type WebsiteLocale } from '../i18n/routing';
import { LilkaWordmark } from './LandingBrand';

export type SiteHeaderProps = {
  locale: WebsiteLocale;
  activeNav?: 'product' | 'papers' | 'company' | 'security' | 'contributors';
  overridePaperAlternate?: { locale: WebsiteLocale; slug: string };
  onOpenDownloads?: () => void;
};

export function preferredDownloadUrl(): string {
  const config = getWebsiteConfig();
  if (typeof navigator === 'undefined') return config.lilkaDownloadUrl;
  const platform = navigator.platform ?? '';
  const userAgent = navigator.userAgent ?? '';
  if (/Win/i.test(platform) || /Windows/i.test(userAgent)) return config.lilkaWindowsDownloadUrl;
  if (/Linux/i.test(platform) || /Linux/i.test(userAgent)) return config.lilkaLinuxDownloadUrl;
  return config.lilkaDownloadUrl;
}

export function SiteHeader({ locale, activeNav, overridePaperAlternate, onOpenDownloads }: SiteHeaderProps) {
  const copy = getSiteCopy(locale);
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const homeHref = localizePath('/', locale);
  const isLanding = activeNav === 'product';
  const sectionHref = (id: string) => (isLanding ? `#${id}` : `${homeHref}#${id}`);

  const navItems = [
    { key: 'process', href: sectionHref(copy.landing.process.id), label: copy.nav.process, isRoute: false, isCurrent: false },
    { key: 'lines', href: sectionHref(copy.landing.lines.id), label: copy.nav.lines, isRoute: false, isCurrent: false },
    { key: 'harness', href: sectionHref(copy.landing.harness.id), label: copy.nav.harness, isRoute: false, isCurrent: false },
    { key: 'explore', href: sectionHref(copy.landing.beyond.id), label: copy.nav.explore, isRoute: false, isCurrent: false },
    { key: 'papers', href: localizePath('/papers', locale), label: copy.nav.papers, isRoute: true, isCurrent: activeNav === 'papers' },
    { key: 'company', href: localizePath('/company', locale), label: copy.nav.company, isRoute: true, isCurrent: activeNav === 'company' },
  ] as const;

  const enPath = switchLocalePath(pathname, 'en', overridePaperAlternate?.locale === 'en' ? overridePaperAlternate.slug : undefined);
  const ptPath = switchLocalePath(pathname, 'pt-BR', overridePaperAlternate?.locale === 'pt-BR' ? overridePaperAlternate.slug : undefined);
  const downloadHref = preferredDownloadUrl();

  return (
    <header className="landing-header">
      <nav className="lk-shell lk-nav" aria-label={copy.nav.label}>
        <LilkaWordmark href={homeHref} ariaLabel={copy.brand.homeAriaLabel} />

        <div className="landing-nav-links">
          {navItems.map((item) =>
            item.isRoute ? (
              <Link key={item.key} to={item.href} aria-current={item.isCurrent ? 'page' : undefined}>
                {item.label}
              </Link>
            ) : (
              <a key={item.key} href={item.href}>
                {item.label}
              </a>
            ),
          )}
        </div>

        <div className="lk-nav-actions">
          <div className="lk-lang-switch" role="group" aria-label={copy.nav.languageLabel}>
            <Link to={enPath} className={locale === 'en' ? 'is-active' : undefined} aria-current={locale === 'en' ? 'true' : undefined}>
              EN
            </Link>
            <span aria-hidden="true">/</span>
            <Link to={ptPath} className={locale === 'pt-BR' ? 'is-active' : undefined} aria-current={locale === 'pt-BR' ? 'true' : undefined}>
              PT
            </Link>
          </div>

          <a className="lk-btn lk-btn--nav landing-cta-interactive" href={downloadHref}>
            <span>{copy.nav.download}</span>
          </a>

          <button
            type="button"
            className="lk-menu-toggle"
            aria-label={menuOpen ? copy.nav.closeMenu : copy.nav.openMenu}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          </button>
        </div>
      </nav>

      <div className={`lk-mobile-drawer${menuOpen ? ' is-open' : ''}`}>
        <div className="lk-mobile-drawer-card">
          {navItems.map((item) =>
            item.isRoute ? (
              <Link key={item.key} to={item.href} aria-current={item.isCurrent ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
                <span>{item.label}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            ) : (
              <a key={item.key} href={item.href} onClick={() => setMenuOpen(false)}>
                <span>{item.label}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            ),
          )}

          <div className="lk-mobile-lang-row">
            <Link to={enPath} className={locale === 'en' ? 'is-active' : undefined} onClick={() => setMenuOpen(false)}>
              EN
            </Link>
            <Link to={ptPath} className={locale === 'pt-BR' ? 'is-active' : undefined} onClick={() => setMenuOpen(false)}>
              PT-BR
            </Link>
          </div>

          {onOpenDownloads ? (
            <button
              type="button"
              className="lk-btn lk-btn--primary lk-mobile-drawer-cta"
              onClick={() => {
                setMenuOpen(false);
                onOpenDownloads();
              }}
            >
              <Download size={15} aria-hidden="true" />
              <span>{copy.nav.allPlatforms}</span>
            </button>
          ) : (
            <a className="lk-btn lk-btn--primary lk-mobile-drawer-cta" href={downloadHref} onClick={() => setMenuOpen(false)}>
              <Download size={15} aria-hidden="true" />
              <span>{copy.nav.download}</span>
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
