import officialWordmark from '@brand/logo-wordmark.jpeg';
import { ArrowRight } from 'lucide-react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { type LegalKind, legalDocuments, legalRelatedLinks, legalVersion } from './legal-content';

export function LegalHeader() {
  return (
    <header className="legal-header">
      <a className="brand" href="/">
        <img className="brand-wordmark legal-brand-wordmark" src={officialWordmark} alt="Lilka Tech" />
      </a>
      <a className="text-link" href="/">
        Back to site <ArrowRight size={16} />
      </a>
    </header>
  );
}

export function LegalFooter() {
  return (
    <footer className="footer legal-footer">
      <div className="page-width footer-inner legal-footer-inner">
        <div className="footer-group">
          <strong>Products</strong>
          <a href="/lilka">Lilka</a>
        </div>
        <div className="footer-group">
          <strong>Legal</strong>
          <a href="/privacy">Privacy</a>
          <a href="/retention">Retention</a>
          <a href="/terms">Terms</a>
          <a href="/contribute">Contributor agreement</a>
          <a href="/contributors">Contributors</a>
        </div>
        <div className="footer-group footer-contact">
          <strong>Contact</strong>
          <a href="mailto:contact@lilka.tech">contact@lilka.tech</a>
          <a href="mailto:support@lilka.tech">support@lilka.tech</a>
        </div>
        <span className="footer-copyright">© 2026 Lilka Tech · Version {legalVersion}</span>
      </div>
    </footer>
  );
}

export function LegalPage({ kind }: { kind: LegalKind }) {
  const document = legalDocuments[kind];
  const related = legalRelatedLinks(kind);
  const reduced = useReducedMotion();

  return (
    <div className={`legal-shell${reduced ? ' is-reduced' : ''}`}>
      <LegalHeader />
      <main className="legal-main">
        <div className="legal-hero">
          <p className="eyebrow">{document.eyebrow}</p>
          <h1>{document.title}</h1>
          <p className="legal-intro">{document.intro}</p>
          <p className="legal-date">Version {legalVersion}</p>
        </div>

        <aside className="legal-notice">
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
              <a key={link.kind} href={`/${link.kind}`} className="legal-related-card">
                <strong>{link.label}</strong>
                <span>{link.description}</span>
              </a>
            ))}
          </div>
        </nav>
      </main>
      <LegalFooter />
    </div>
  );
}
