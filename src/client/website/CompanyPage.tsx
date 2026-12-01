import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { companyCopy } from './copy/company.en';
import './pages.css';

export function CompanyPage() {
  const reduced = useReducedMotion();
  const copy = companyCopy;

  return (
    <div className={`site-shell landing company-page${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader
        links={[
          { href: '/lilka', label: copy.nav.lilka },
          { href: '/security', label: copy.nav.security },
          { href: copy.contact.github, label: copy.nav.github, external: true },
        ]}
        cta={
          <a className="landing-button landing-cta-interactive" href="/lilka">
            {copy.hero.primaryCta}
          </a>
        }
      />

      <main>
        <section className="measure company-hero">
          <p className="company-eyebrow">{copy.hero.eyebrow}</p>
          <h1>{copy.hero.title}</h1>
          <p className="company-lede">{copy.hero.subtitle}</p>
          <div className="company-actions">
            <a className="landing-button landing-cta-interactive" href="/lilka">
              {copy.hero.primaryCta}
            </a>
          </div>
          <p className="company-note">{copy.hero.note}</p>
        </section>

        <section className="measure company-section company-thesis">
          <p className="company-kicker">{copy.thesis.label}</p>
          <h2>{copy.thesis.title}</h2>
          {copy.thesis.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>

        <section className="measure company-section">
          <p className="company-kicker">{copy.products.label}</p>
          <h2>{copy.products.title}</h2>
          <div className="company-product-grid">
            {copy.products.items.map((product) => (
              <article className="company-product-card" key={product.name}>
                <span className="company-product-kind">{product.kind}</span>
                <h3>{product.name}</h3>
                <p>{product.description}</p>
                <a className="landing-link" href={product.href}>
                  {product.cta} →
                </a>
              </article>
            ))}
          </div>
        </section>

        <section className="measure company-section">
          <p className="company-kicker">{copy.principles.label}</p>
          <h2>{copy.principles.title}</h2>
          <div className="company-principle-grid">
            {copy.principles.items.map((principle) => (
              <article className="company-principle" key={principle.title}>
                <h3>{principle.title}</h3>
                <p>{principle.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="measure company-section company-contact" id="contact">
          <p className="company-kicker">{copy.contact.label}</p>
          <h2>{copy.contact.title}</h2>
          <p>{copy.contact.body}</p>
          <div className="company-actions">
            <a className="landing-button landing-cta-interactive" href={`mailto:${copy.contact.email}`}>
              {copy.contact.email}
            </a>
            <a className="landing-link" href={copy.contact.github} rel="noreferrer">
              GitHub →
            </a>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
