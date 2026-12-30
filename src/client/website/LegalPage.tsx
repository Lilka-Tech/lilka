import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { getSiteCopy } from './copy';
import type { WebsiteLocale } from './i18n/routing';
import { type LegalKind, legalDocuments, legalRelatedLinks, legalVersion } from './legal-content';
import './lilka-landing.css';

export function LegalPage({ kind, fromLocale }: { kind: LegalKind; fromLocale?: WebsiteLocale }) {
  const document = legalDocuments[kind];
  const related = legalRelatedLinks(kind);
  const reduced = useReducedMotion();
  const ptNotice = fromLocale === 'pt-BR' ? getSiteCopy('pt-BR').legalNotice.englishOnlyNotice : null;

  return (
    <div className={`site-shell landing lilka-landing legal-shell${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale="en" />

      <main className="legal-main">
        <div className="legal-hero">
          <p className="eyebrow">{document.eyebrow}</p>
          <h1>{document.title}</h1>
          <p className="legal-intro">{document.intro}</p>
          <p className="legal-date">Version {legalVersion} · Developer Preview (v0.2.0)</p>
        </div>

        <aside className="legal-notice">
          {ptNotice ? <p className="legal-pt-note">{ptNotice}</p> : null}
          Public Lilka developer-preview document. It will be reviewed before commercial launch and regional expansion. If translations conflict, the English
          version published on this site prevails.
        </aside>

        <section className="legal-summary" aria-label="Summary">
          <h2>At a glance</h2>
          <ul>
            {document.summary.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <nav className="legal-toc" aria-label="Table of contents">
          <h2>Contents</h2>
          <ol>
            {document.sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="legal-sections">
          {document.sections.map((section) => (
            <section key={section.id} id={section.id}>
              <h2>{section.title}</h2>
              {section.body}
            </section>
          ))}
        </div>

        <nav className="legal-related" aria-label="Related documents">
          <h2>Related documents</h2>
          <div className="legal-related-grid">
            {related.map((link) => (
              <Link key={link.kind} to={`/${link.kind}`} className="legal-related-card">
                <strong>{link.label}</strong>
                <span>{link.description}</span>
              </Link>
            ))}
          </div>
        </nav>
      </main>

      <SiteFooter locale="en" />
    </div>
  );
}
