import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getSiteCopy } from './copy';
import type { WebsiteLocale } from './i18n/routing';
import './lilka-landing.css';
import './pages.css';

export function SecurityPage({ locale = 'en' }: { locale?: WebsiteLocale }) {
  const reduced = useReducedMotion();
  const { security } = getSiteCopy(locale);

  return (
    <div className={`site-shell landing lilka-landing legal-shell${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale={locale} activeNav="security" />

      <main className="legal-main">
        <div className="legal-hero">
          <p className="eyebrow">{security.eyebrow}</p>
          <h1>{security.title}</h1>
          <p className="legal-intro">{security.intro}</p>
          <p className="legal-date">{security.dateLabel}</p>
        </div>

        <aside className="legal-notice">{security.notice}</aside>

        <section className="legal-summary" aria-label={security.summaryTitle}>
          <h2>{security.summaryTitle}</h2>
          <ul>
            {security.summary.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <nav className="legal-toc" aria-label={security.tocTitle}>
          <h2>{security.tocTitle}</h2>
          <ol>
            {security.sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="legal-sections">
          {security.sections.map((section) => (
            <section key={section.id} id={section.id}>
              <h2>{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {section.points ? (
                <ul className="legal-list">
                  {section.points.map((point) => (
                    <li key={point.term}>
                      <strong>{point.term}.</strong> {point.body}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>

        <nav className="legal-related" aria-label={security.relatedTitle}>
          <h2>{security.relatedTitle}</h2>
          <div className="legal-related-grid">
            {security.related.map((item) => (
              <Link key={item.href} to={item.href} className="legal-related-card">
                <strong>{item.title}</strong>
                <span>{item.description}</span>
              </Link>
            ))}
          </div>
        </nav>
      </main>

      <SiteFooter locale={locale} />
    </div>
  );
}
