import { contributors } from './contributors';
import { LegalFooter, LegalHeader } from './LegalPage';
import './contribution.css';

export function ContributorsPage() {
  return (
    <div className="legal-shell">
      <LegalHeader />
      <main className="legal-main contribution-main">
        <div className="legal-hero">
          <p className="eyebrow">People behind the product</p>
          <h1>Built with contribution.</h1>
          <p className="legal-intro">
            People who contributed to Lilka's code, with credit linked to each public profile. Git history preserves authorship for every change.
          </p>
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
          <h2>Your name could be here too.</h2>
          <p>A fix, a test, a clearer explanation. Every incorporated contribution is part of the work that supports Lilka.</p>
          <a href="/contribute">Read the agreement and contribute →</a>
          <h2>How we recognize participation</h2>
          <p>
            The list is updated from human profiles associated with repository contributions. Bots and AI tools are not presented as human authors. Credit
            corrections can be requested at <a href="mailto:contact@lilka.tech">contact@lilka.tech</a>.
          </p>
        </section>
      </main>
      <LegalFooter />
    </div>
  );
}
