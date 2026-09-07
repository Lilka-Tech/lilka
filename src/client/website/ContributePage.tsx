import { useState } from 'react';
import { agreement, agreementSha256 } from './contribution-agreement';
import { LegalFooter, LegalHeader } from './LegalPage';
import './contribution.css';

export function ContributePage() {
  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const valid = reviewed && name.trim().length >= 2 && name.trim().length <= 120 && !/[\r\n]/.test(name) && /^[1-9]\d{0,8}$/.test(number);
  const declaration = `I agree to the Lilka Contributor Agreement v${agreement.version} (SHA-256: ${agreementSha256}).\nName: ${name.trim()}`;
  return (
    <div className="legal-shell">
      <LegalHeader />
      <main className="legal-main contribution-main">
        <div className="legal-hero">
          <p className="eyebrow">Contribua com o Lilka</p>
          <h1>
            Seu trabalho.
            <br />
            Parte do Lilka.
          </h1>
          <p className="legal-intro">Uma permissão clara para incorporar sua contribuição. Autoria preservada, crédito público e aceite verificável.</p>
          <p className="legal-date">
            Versão {agreement.version} · Vigência {agreement.effectiveDate}
          </p>
        </div>
        <section className="legal-summary">
          <h2>Antes de contribuir</h2>
          <ul>
            <li>Você mantém a autoria e licencia o uso, a adaptação e a distribuição no Lilka, inclusive em versões comerciais.</li>
            <li>O aceite deve ser publicado por você no GitHub. A visita a esta página não registra uma assinatura.</li>
            <li>
              A integração depende de revisão e testes. <a href="/contributors">Conheça quem participa →</a>
            </li>
          </ul>
        </section>
        <nav className="legal-toc" aria-label="Índice do acordo">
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
          <h2 id="record-agreement">Registre seu aceite no PR</h2>
          <p>
            Informe seu nome público e o número do PR. Copie a declaração e publique-a como comentário usando sua própria conta GitHub. O check verificará a
            autoria da conta e a versão do acordo.
          </p>
          <p>
            Se ainda não abriu um PR, <a href="https://github.com/Lilka-Tech/lilka/compare">abra uma proposta no GitHub</a> e volte com o número. O acesso ao
            repositório depende das permissões da sua conta.
          </p>
          <label htmlFor="contributor-name">Nome público</label>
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
          <label htmlFor="contributor-pr">Número do pull request</label>
          <input
            id="contributor-pr"
            inputMode="numeric"
            pattern="[1-9][0-9]*"
            value={number}
            onChange={(e) => {
              setNumber(e.target.value);
              setCopied(false);
            }}
            placeholder="Ex.: 42"
          />
          <label className="contribution-checkbox">
            <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
            Li o acordo e quero preparar minha declaração para publicá-la pessoalmente no GitHub.
          </label>
          <label htmlFor="contributor-declaration">Declaração de aceite</label>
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
              Copiar declaração
            </button>
            {valid && (
              <a className="contribution-open" href={`https://github.com/Lilka-Tech/lilka/pull/${number}#issuecomment-new`} target="_blank" rel="noreferrer">
                Abrir PR para publicar →
              </a>
            )}
          </div>
          <p role="status" aria-live="polite">
            {copyError
              ? 'Não foi possível copiar. Selecione e copie a declaração acima.'
              : copied
                ? 'Declaração copiada. O aceite só será registrado quando você publicar o comentário no GitHub.'
                : 'Nenhum aceite registrado nesta página.'}
          </p>
          <details>
            <summary>Versão e integridade do documento</summary>
            <p className="contribution-hash">SHA-256: {agreementSha256}</p>
            <a href="/legal/CLA.md" download>
              Baixar acordo
            </a>
          </details>
        </section>
      </main>
      <LegalFooter />
    </div>
  );
}
