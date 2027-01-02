import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { contributors } from './contributors';
import { getSiteCopy } from './copy';
import type { WebsiteLocale } from './i18n/routing';
import './lilka-landing.css';
import './contribution.css';

export function ContributorsPage({ locale = 'en' }: { locale?: WebsiteLocale }) {
  const reduced = useReducedMotion();
  const { contributors: copy } = getSiteCopy(locale);

  return (
    <div className={`site-shell landing lilka-landing legal-shell${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale={locale} activeNav="contributors" />

      <main className="legal-main contribution-main">
        <div className="legal-hero">
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p className="legal-intro">{copy.intro}</p>
        </div>

        <div className="contributors-grid">
          {contributors.map((person) => (
            <a className="contributor-card" href={person.url} key={person.login} target="_blank" rel="noreferrer">
              <span className="contributor-initial" aria-hidden="true">
                {person.name[0]}
              </span>
              <strong>{person.name}</strong>
              <span>@{person.login} ↗</span>
            </a>
          ))}
        </div>

        <section className="legal-sections">
          <h2>{copy.joinTitle}</h2>
          <p>{copy.joinBody}</p>
          <Link to="/contribute">{copy.joinCta} →</Link>
          <h2>{copy.recognitionTitle}</h2>
          <p>
            {copy.recognitionPrefix}
            <a href={`mailto:${copy.contactEmail}`}>{copy.contactEmail}</a>.
          </p>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </div>
  );
}
