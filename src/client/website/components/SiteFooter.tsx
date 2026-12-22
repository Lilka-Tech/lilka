const docs = 'https://github.com/Lilka-Tech/lilka#readme';
const github = 'https://github.com/Lilka-Tech';

export type SiteFooterLabels = {
  product: string;
  papers: string;
  documentation: string;
  github: string;
  security: string;
  privacy: string;
  retention: string;
  terms: string;
  contribute: string;
  contributors: string;
  copyright: string;
};

const defaultLabels: SiteFooterLabels = {
  product: 'Lilka',
  papers: 'Papers',
  documentation: 'Documentation',
  github: 'GitHub',
  security: 'Security',
  privacy: 'Privacy',
  retention: 'Data retention',
  terms: 'Terms of use',
  contribute: 'Contribute',
  contributors: 'Contributors',
  copyright: '© 2026 Lilka Tech',
};

/**
 * Shared footer for the company and product pages. Product navigation comes
 * first so every page can be traversed without the header; legal links stay in
 * the same order as the existing site.
 */
export function SiteFooter({ labels = defaultLabels }: { labels?: SiteFooterLabels }) {
  return (
    <footer className="measure landing-footer">
      <a href="/lilka">{labels.product}</a>
      <a href="/papers">{labels.papers}</a>
      <a href={docs}>{labels.documentation}</a>
      <a href={github}>{labels.github}</a>
      <a href="/security">{labels.security}</a>
      <a href="/privacy">{labels.privacy}</a>
      <a href="/retention">{labels.retention}</a>
      <a href="/terms">{labels.terms}</a>
      <a href="/contribute">{labels.contribute}</a>
      <a href="/contributors">{labels.contributors}</a>
      <span>{labels.copyright}</span>
    </footer>
  );
}
