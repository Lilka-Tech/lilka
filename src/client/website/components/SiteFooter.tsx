const docs = 'https://github.com/Lilka-Tech/lilka#readme';
const github = 'https://github.com/Lilka-Tech';

/**
 * Shared footer for the company and product pages. Product navigation comes
 * first so every page can be traversed without the header; legal links stay in
 * the same order as the existing site.
 */
export function SiteFooter() {
  return (
    <footer className="measure landing-footer">
      <a href="/lilka">Lilka</a>
      <a href={docs}>Documentation</a>
      <a href={github}>GitHub</a>
      <a href="/security">Security</a>
      <a href="/privacy">Privacy</a>
      <a href="/retention">Data retention</a>
      <a href="/terms">Terms of use</a>
      <a href="/contribute">Contribute</a>
      <a href="/contributors">Contributors</a>
      <span>© 2026 Lilka Tech</span>
    </footer>
  );
}
