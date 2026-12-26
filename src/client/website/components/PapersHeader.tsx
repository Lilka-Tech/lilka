import { Link } from 'react-router-dom';
import { getWebsiteConfig } from '../config';
import { landingCopy } from '../copy/landing.pt';
import { LilkaWordmark } from './LandingBrand';

export function PapersHeader({ active }: { active: 'index' | 'detail' }) {
  const config = getWebsiteConfig();

  return (
    <header className="landing-header">
      <nav className="lk-shell lk-nav" aria-label="Navegação principal">
        <LilkaWordmark href="/" />

        <div className="landing-nav-links">
          <Link className="papers-nav-link" to="/">
            {landingCopy.nav.product}
          </Link>
          <Link className="papers-nav-link" to="/papers" aria-current={active === 'index' ? 'page' : undefined}>
            {landingCopy.nav.papers}
          </Link>
          <a className="papers-nav-link" href="/company">
            {landingCopy.footer.legal.company}
          </a>
        </div>

        <div className="lk-nav-actions">
          <a className="lk-btn lk-btn--nav landing-cta-interactive" href={config.lilkaDownloadUrl}>
            <span>{landingCopy.nav.download}</span>
          </a>
        </div>
      </nav>
    </header>
  );
}

export function PapersFooter() {
  return (
    <footer className="landing-footer">
      <div className="lk-shell lk-footer-inner">
        <div className="lk-footer-main">
          <div className="lk-footer-left">
            <LilkaWordmark href="/" compact />
            <span className="lk-footer-copy">{landingCopy.footer.copyright}</span>
          </div>
          <div className="lk-footer-right">
            <a href={landingCopy.footer.githubUrl} rel="noreferrer">
              {landingCopy.footer.github}
            </a>
            <span className="lk-footer-dot" aria-hidden="true">
              ·
            </span>
            <a href={landingCopy.footer.docsUrl} rel="noreferrer">
              {landingCopy.footer.docs}
            </a>
          </div>
        </div>

        <nav className="lk-footer-legal" aria-label="Links institucionais e legais">
          <Link to="/">{landingCopy.nav.product}</Link>
          <Link to="/papers">{landingCopy.footer.legal.papers}</Link>
          <a href="/company">{landingCopy.footer.legal.company}</a>
          <a href="/security">{landingCopy.footer.legal.security}</a>
          <a href="/privacy">{landingCopy.footer.legal.privacy}</a>
          <a href="/terms">{landingCopy.footer.legal.terms}</a>
        </nav>
      </div>
    </footer>
  );
}
