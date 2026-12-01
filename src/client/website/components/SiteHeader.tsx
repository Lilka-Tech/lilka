import type { ReactNode } from 'react';

export type SiteNavLink = {
  href: string;
  label: string;
  external?: boolean;
};

/**
 * Shared top navigation for the company and product pages. The wordmark links
 * back to the company home; section anchors and product links are declared by
 * each page so the header stays honest about where it leads.
 */
export function SiteHeader({ links, cta, brandHref = '/' }: { links: SiteNavLink[]; cta?: ReactNode; brandHref?: string }) {
  return (
    <header className="landing-header">
      <nav className="measure landing-nav" aria-label="Main navigation">
        <a className="landing-brand" href={brandHref} aria-label="Lilka Tech home">
          <span className="landing-wordmark" />
        </a>
        <div className="landing-nav-links">
          {links.map((link) => (
            <a key={`${link.href}:${link.label}`} href={link.href} {...(link.external ? { rel: 'noreferrer' } : {})}>
              {link.label}
            </a>
          ))}
        </div>
        {cta}
      </nav>
    </header>
  );
}
