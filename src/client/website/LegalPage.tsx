import officialLogo from '@brand/logo-mark.jpeg';
import officialWordmark from '@brand/logo-wordmark.jpeg';
import { ArrowRight } from 'lucide-react';
import { type LegalKind, legalDocuments, legalRelatedLinks, legalVersion } from './legal-content';

export function LegalHeader() {
  return (
    <header className="legal-header">
      <a className="brand" href="/">
        <img className="brand-mark" src={officialLogo} alt="" />
        <img className="brand-wordmark legal-brand-wordmark" src={officialWordmark} alt="Lilka" />
      </a>
      <a className="text-link" href="/">
        Voltar ao site <ArrowRight size={16} />
      </a>
    </header>
  );
}

export function LegalFooter() {
  return (
    <footer className="footer legal-footer">
      <div className="page-width footer-inner legal-footer-inner">
        <div className="footer-group">
          <strong>Documentos legais</strong>
          <a href="/privacy">Privacidade</a>
          <a href="/retention">Retenção</a>
          <a href="/terms">Termos</a>
          <a href="/contribute">Acordo de contribuição</a>
          <a href="/contributors">Colaboradores</a>
        </div>
        <div className="footer-group footer-contact">
          <strong>Contato</strong>
          <a href="mailto:contact@lilka.tech">contact@lilka.tech</a>
          <a href="mailto:support@lilka.tech">support@lilka.tech</a>
        </div>
        <span className="footer-copyright">© 2026 Lilka · Versão {legalVersion}</span>
      </div>
    </footer>
  );
}

export function LegalPage({ kind }: { kind: LegalKind }) {
  const document = legalDocuments[kind];
  const related = legalRelatedLinks(kind);

  return (
    <div className="legal-shell">
      <LegalHeader />
      <main className="legal-main">
        <div className="legal-hero">
          <p className="eyebrow">{document.eyebrow}</p>
          <h1>{document.title}</h1>
          <p className="legal-intro">{document.intro}</p>
          <p className="legal-date">Versão {legalVersion}</p>
        </div>

        <aside className="legal-notice">
          Documento público do beta Lilka. Será revisado antes do lançamento comercial e de expansões regionais. Em caso de conflito entre traduções, prevalece
          a versão em português publicada neste site.
        </aside>

        <section className="legal-summary" aria-label="Resumo">
          <h2>Em resumo</h2>
          <ul>
            {document.summary.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <nav className="legal-toc" aria-label="Índice do documento">
          <h2>Índice</h2>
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

        <nav className="legal-related" aria-label="Documentos relacionados">
          <h2>Documentos relacionados</h2>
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
