import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { SiteFooter } from './components/SiteFooter';
import { SiteHeader } from './components/SiteHeader';
import { WebsiteBackground } from './components/WebsiteBackground';
import { agreement, agreementSha256 } from './contribution-agreement';
import { getSiteCopy } from './copy';
import type { WebsiteLocale } from './i18n/routing';
import './lilka-landing.css';
import './contribution.css';

export function ContributePage({ fromLocale }: { fromLocale?: WebsiteLocale }) {
  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const reduced = useReducedMotion();
  const ptNotice = fromLocale === 'pt-BR' ? getSiteCopy('pt-BR').legalNotice.englishOnlyNotice : null;
  const valid = reviewed && name.trim().length >= 2 && name.trim().length <= 120 && !/[\r\n]/.test(name) && /^[1-9]\d{0,8}$/.test(number);
  const declaration = `I agree to the Lilka Contributor Agreement v${agreement.version} (SHA-256: ${agreementSha256}).\nName: ${name.trim()}`;

  return (
    <div className={`site-shell landing lilka-landing legal-shell${reduced ? ' is-reduced' : ''}`}>
      <WebsiteBackground reduced={reduced} />
      <SiteHeader locale="en" />

      <main className="legal-main contribution-main">
        <div className="legal-hero">
          <p className="eyebrow">Contribute to Lilka</p>
          <h1>
            Your work.
            <br />
            Part of Lilka.
          </h1>
          <p className="legal-intro">Clear permission to incorporate your contribution. Authorship preserved, public credit, and verifiable acceptance.</p>
          <p className="legal-date">
            Version {agreement.version} · Effective {agreement.effectiveDate}
          </p>
        </div>

        {ptNotice ? <aside className="legal-notice">{ptNotice}</aside> : null}

        <section className="legal-summary">
          <h2>Before you contribute</h2>
          <ul>
            <li>You keep authorship and license use, adaptation, and distribution in Lilka, including commercial releases.</li>
            <li>Acceptance must be published by you on GitHub. Visiting this page does not record a signature.</li>
            <li>
              Integration still requires review and tests. <Link to="/contributors">Meet the contributors →</Link>
            </li>
          </ul>
        </section>

        <nav className="legal-toc" aria-label="Agreement contents">
          <ol>
            {agreement.sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="legal-sections">
          {agreement.sections.map((section) => (
            <section id={section.id} key={section.id}>
              <h2>{section.title}</h2>
              <p>{section.text}</p>
            </section>
          ))}
        </div>

        <section className="contribution-accept" aria-labelledby="record-agreement">
          <h2 id="record-agreement">Record your acceptance on the PR</h2>
          <p>
            Enter your public name and PR number. Copy the declaration and publish it as a comment using your own GitHub account. The check verifies account
            authorship and agreement version.
          </p>
          <p>
            If you have not opened a PR yet, <a href="https://github.com/Lilka-Tech/lilka/compare">open a proposal on GitHub</a> and return with the number.
            Repository access depends on your account permissions.
          </p>
          <label htmlFor="contributor-name">Public name</label>
          <input
            id="contributor-name"
            autoComplete="name"
            maxLength={120}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setCopied(false);
            }}
          />
          <label htmlFor="contributor-pr">Pull request number</label>
          <input
            id="contributor-pr"
            inputMode="numeric"
            pattern="[1-9][0-9]*"
            value={number}
            onChange={(e) => {
              setNumber(e.target.value);
              setCopied(false);
            }}
            placeholder="e.g. 42"
          />
          <label className="contribution-checkbox">
            <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />I have read the agreement and want to prepare my
            declaration to publish it personally on GitHub.
          </label>
          <label htmlFor="contributor-declaration">Acceptance declaration</label>
          <textarea id="contributor-declaration" readOnly value={declaration} rows={5} />
          <div className="contribution-actions">
            <button
              type="button"
              disabled={!valid}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(declaration);
                  setCopied(true);
                  setCopyError(false);
                } catch {
                  setCopyError(true);
                }
              }}
            >
              Copy declaration
            </button>
            {valid ? (
              <a className="contribution-open" href={`https://github.com/Lilka-Tech/lilka/pull/${number}#issuecomment-new`} target="_blank" rel="noreferrer">
                Open PR to publish →
              </a>
            ) : null}
          </div>
          <p role="status" aria-live="polite">
            {copyError
              ? 'Could not copy. Select and copy the declaration above.'
              : copied
                ? 'Declaration copied. Acceptance is recorded only when you publish the comment on GitHub.'
                : 'No acceptance recorded on this page.'}
          </p>
          <details>
            <summary>Document version and integrity</summary>
            <p className="contribution-hash">SHA-256: {agreementSha256}</p>
            <a href="/legal/CLA.md" download>
              Download agreement
            </a>
          </details>
        </section>
      </main>

      <SiteFooter locale="en" />
    </div>
  );
}
