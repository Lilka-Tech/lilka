import { contributors } from './contributors';
import { LegalFooter, LegalHeader } from './LegalPage';
import './contribution.css';
export function ContributorsPage() {
  return (
    <div className="legal-shell">
      <LegalHeader />
      <main className="legal-main contribution-main">
        <div className="legal-hero">
          <p className="eyebrow">Pessoas por trás do produto</p>
          <h1>Construído com contribuição.</h1>
          <p className="legal-intro">
            Pessoas que participaram do código do Lilka, com crédito ligado ao perfil público de cada uma. O histórico Git preserva a autoria de cada alteração.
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
          <h2>Seu nome também pode estar aqui.</h2>
          <p>Uma melhoria, um teste, uma explicação mais clara. Cada contribuição incorporada faz parte do trabalho que sustenta o Lilka.</p>
          <a href="/contribute">Leia o acordo e contribua →</a>
          <h2>Como reconhecemos a participação</h2>
          <p>
            A lista é atualizada a partir dos perfis humanos associados às contribuições no repositório. Bots e ferramentas de IA não são apresentados como
            autores humanos. Correções de crédito podem ser solicitadas por <a href="mailto:contact@lilka.tech">contact@lilka.tech</a>.
          </p>
        </section>
      </main>
      <LegalFooter />
    </div>
  );
}
