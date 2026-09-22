/**
 * Full-page backdrop for the marketing site. Now a flat surface in the app's dark tone — the shade
 * / grid / gradient washes were removed at the client's request. Kept as a component (decorative,
 * aria-hidden, and carrying the is-animated marker the tests assert) so the page structure and
 * reduced-motion contract stay stable.
 */
export function WebsiteBackground({ reduced }: { reduced: boolean }) {
  return <div className={`landing-backdrop${reduced ? '' : ' is-animated'}`} aria-hidden="true" />;
}
