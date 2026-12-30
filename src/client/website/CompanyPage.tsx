import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { preferredDownloadUrl, SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getSiteCopy } from './copy';
import { localizePath, type WebsiteLocale } from './i18n/routing';
import './lilka-landing.css';
import './pages.css';

export function CompanyPage({ locale = 'en' }: { locale?: WebsiteLocale }) {
  const reduced = useReducedMotion();
  const copy = getSiteCopy(locale);
  const { company } = copy;
  const downloadUrl = preferredDownloadUrl();

  return (
    <div className={`site-shell landing lilka-landing company-page${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale={locale} activeNav="company" />

      <main>
        <section className="lk-shell company-hero">
          <p className="company-eyebrow">{company.eyebrow}</p>
          <h1>{company.title}</h1>
          <p className="company-lede">{company.subtitle}</p>
          <div className="company-actions">
            <Link className="lk-btn lk-btn--primary landing-cta-interactive" to={localizePath('/', locale)}>
              {company.primaryCta}
            </Link>
            <Link className="lk-btn lk-btn--secondary" to={localizePath('/security', locale)}>
              {company.secondaryCta}
            </Link>
          </div>
          <p className="company-note">{company.note}</p>
        </section>

        <section className="lk-shell company-section company-thesis">
          <p className="company-kicker">{company.thesis.label}</p>
          <h2>{company.thesis.title}</h2>
          {company.thesis.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>

        <section className="lk-shell company-section">
          <p className="company-kicker">{company.product.label}</p>
          <h2>{company.product.title}</h2>
          <div className="company-product-grid">
            <article className="company-product-card">
              <span className="company-product-kind">{company.product.kind}</span>
              <h3>{company.product.name}</h3>
              <p>{company.product.description}</p>
              <div className="company-actions">
                <Link className="lk-btn lk-btn--secondary" to={localizePath('/', locale)}>
                  {company.product.cta}
                </Link>
                <a className="company-inline-link" href={downloadUrl}>
                  {copy.nav.download} →
                </a>
              </div>
            </article>
          </div>
        </section>

        <section className="lk-shell company-section">
          <p className="company-kicker">{company.principles.label}</p>
          <h2>{company.principles.title}</h2>
          <div className="company-principle-grid">
            {company.principles.items.map((principle) => (
              <article className="company-principle" key={principle.title}>
                <h3>{principle.title}</h3>
                <p>{principle.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lk-shell company-section">
          <p className="company-kicker">{company.license.label}</p>
          <h2>{company.license.title}</h2>
          <p>{company.license.body}</p>
          <div className="company-actions">
            <Link className="company-inline-link" to="/terms">
              {company.license.linkLabel} →
            </Link>
          </div>
        </section>

        <section className="lk-shell company-section company-contact" id="contact">
          <p className="company-kicker">{company.contact.label}</p>
          <h2>{company.contact.title}</h2>
          <p>{company.contact.body}</p>
          <div className="company-actions">
            <a className="lk-btn lk-btn--secondary" href={`mailto:${company.contact.email}`}>
              {company.contact.email}
            </a>
            <a className="company-inline-link" href={company.contact.github} rel="noreferrer">
              {company.contact.githubLabel} →
            </a>
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </div>
  );
}
