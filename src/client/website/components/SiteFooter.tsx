import { Link } from 'react-router-dom';
import { getSiteCopy } from '../copy';
import { localizePath, type WebsiteLocale } from '../i18n/routing';
import { LilkaWordmark } from './LandingBrand';

export function SiteFooter({ locale }: { locale: WebsiteLocale }) {
  const copy = getSiteCopy(locale);

  return (
    <footer className="landing-footer">
      <div className="lk-shell lk-footer-inner">
        <div className="lk-footer-main">
          <div className="lk-footer-left">
            <LilkaWordmark href={localizePath('/', locale)} compact ariaLabel={copy.brand.homeAriaLabel} />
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
            <span className="lk-footer-version">{copy.footer.versionBadge}</span>
          </div>
        </div>

        <nav className="lk-footer-legal" aria-label={copy.footer.legalNavLabel}>
          <Link to={localizePath('/', locale)}>{copy.footer.links.product}</Link>
          <Link to={localizePath('/company', locale)}>{copy.footer.links.company}</Link>
          <Link to={localizePath('/papers', locale)}>{copy.footer.links.papers}</Link>
          <Link to={localizePath('/security', locale)}>{copy.footer.links.security}</Link>
          <Link to="/privacy">{copy.footer.links.privacy}</Link>
          <Link to="/retention">{copy.footer.links.retention}</Link>
          <Link to="/terms">{copy.footer.links.terms}</Link>
          <Link to="/contribute">{copy.footer.links.contribute}</Link>
          <Link to={localizePath('/contributors', locale)}>{copy.footer.links.contributors}</Link>
        </nav>
      </div>
    </footer>
  );
}
