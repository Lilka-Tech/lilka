import type { PaperBenchmarksBlock } from '../lib/papers-api';
import { formatPaperDate } from '../lib/papers-api';

const STATUS_LABEL: Record<PaperBenchmarksBlock['status'], string> = {
  pending: 'Aguardando execução da bateria',
  partial: 'Resultados parciais publicados',
  complete: 'Resultados consolidados',
};

export function PaperBenchmarksSection({ benchmarks }: { benchmarks: PaperBenchmarksBlock }) {
  const isPending = benchmarks.status === 'pending';

  return (
    <section id="benchmarks" className="paper-benchmarks" aria-labelledby="benchmarks-heading">
      <div className="paper-benchmarks-head">
        <div className="paper-meta-row">
          <span className="paper-status-badge">
            <span className="paper-status-dot" aria-hidden="true" />
            <span>{STATUS_LABEL[benchmarks.status]}</span>
          </span>
          {benchmarks.updatedAt ? <span>Atualizado em {formatPaperDate(benchmarks.updatedAt)}</span> : null}
        </div>
        <h2 id="benchmarks-heading">{benchmarks.headline}</h2>
        <p className="paper-benchmarks-note">{benchmarks.methodologyNote}</p>
      </div>

      {(benchmarks.plannedSuites.length > 0 || benchmarks.metricsTracked.length > 0) && (
        <div className="paper-benchmarks-meta-grid">
          {benchmarks.plannedSuites.length > 0 ? (
            <div className="paper-benchmarks-panel">
              <h3>Suites no protocolo</h3>
              <ul className="paper-benchmarks-list">
                {benchmarks.plannedSuites.map((suite) => (
                  <li key={suite}>{suite}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {benchmarks.metricsTracked.length > 0 ? (
            <div className="paper-benchmarks-panel">
              <h3>Métricas rastreadas</h3>
              <ul className="paper-tags">
                {benchmarks.metricsTracked.map((metric) => (
                  <li key={metric} className="paper-tag">
                    {metric}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      {benchmarks.entries.length > 0 ? (
        <section aria-labelledby="paper-benchmarks-caption" className="paper-table-wrap">
          <table className="paper-table paper-benchmarks-table">
            <caption id="paper-benchmarks-caption">
              {isPending ? 'Matriz comparativa reservada para os resultados do benchmark' : 'Resultados comparativos de benchmark'}
            </caption>
            <thead>
              <tr>
                <th scope="col">Modelo</th>
                <th scope="col">Harness</th>
                <th scope="col">Suite</th>
                <th scope="col">Resultado</th>
                <th scope="col">Custo (USD)</th>
                <th scope="col">Latência</th>
                <th scope="col">Tokens</th>
                <th scope="col">Observações</th>
              </tr>
            </thead>
            <tbody>
              {benchmarks.entries.map((entry) => (
                <tr key={`${entry.model}:${entry.harness}:${entry.suite}`}>
                  <th scope="row">{entry.model}</th>
                  <td data-label="Harness">{entry.harness}</td>
                  <td data-label="Suite">{entry.suite}</td>
                  <td data-label="Resultado">
                    <span className={`paper-benchmark-score${isPending ? ' paper-benchmark-score--pending' : ''}`}>{entry.score}</span>
                  </td>
                  <td data-label="Custo (USD)">{entry.costUsd ?? 'N/D'}</td>
                  <td data-label="Latência">{entry.latency ?? 'N/D'}</td>
                  <td data-label="Tokens">{entry.tokens ?? 'N/D'}</td>
                  <td data-label="Observações">{entry.notes ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </section>
  );
}
