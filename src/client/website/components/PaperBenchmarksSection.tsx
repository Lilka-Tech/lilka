import type { SiteCopy } from '../copy/types';
import type { WebsiteLocale } from '../i18n/routing';
import { formatPaperDate, type PaperBenchmarksBlock } from '../lib/papers-api';

export function PaperBenchmarksSection({ benchmarks, locale, ui }: { benchmarks: PaperBenchmarksBlock; locale: WebsiteLocale; ui: SiteCopy['papersUi'] }) {
  const isPending = benchmarks.status === 'pending';
  const statusLabel =
    benchmarks.status === 'pending'
      ? ui.benchmarks.statusPending
      : benchmarks.status === 'partial'
        ? ui.benchmarks.statusPartial
        : ui.benchmarks.statusComplete;

  return (
    <section id="benchmarks" className="paper-benchmarks" aria-labelledby="benchmarks-heading">
      <div className="paper-benchmarks-head">
        <div className="paper-meta-row">
          <span className="paper-status-badge">
            <span className="paper-status-dot" aria-hidden="true" />
            <span>{statusLabel}</span>
          </span>
          {benchmarks.updatedAt ? (
            <span>
              {ui.benchmarks.updatedPrefix} {formatPaperDate(benchmarks.updatedAt, locale, ui.draftLabel)}
            </span>
          ) : null}
        </div>
        <h2 id="benchmarks-heading">{benchmarks.headline || ui.benchmarks.headingFallback}</h2>
        <p className="paper-benchmarks-note">{benchmarks.methodologyNote}</p>
      </div>

      {benchmarks.plannedSuites.length > 0 || benchmarks.metricsTracked.length > 0 ? (
        <div className="paper-benchmarks-meta-grid">
          {benchmarks.plannedSuites.length > 0 ? (
            <div className="paper-benchmarks-panel">
              <h3>{ui.benchmarks.plannedSuitesTitle}</h3>
              <ul className="paper-benchmarks-list">
                {benchmarks.plannedSuites.map((suite) => (
                  <li key={suite}>{suite}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {benchmarks.metricsTracked.length > 0 ? (
            <div className="paper-benchmarks-panel">
              <h3>{ui.benchmarks.metricsTitle}</h3>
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
      ) : null}

      {benchmarks.entries.length > 0 ? (
        <section className="paper-table-wrap" aria-labelledby="paper-benchmarks-caption">
          <table className="paper-table paper-benchmarks-table">
            <caption id="paper-benchmarks-caption">{isPending ? ui.benchmarks.captionPending : ui.benchmarks.captionComplete}</caption>
            <thead>
              <tr>
                <th scope="col">{ui.benchmarks.columns.model}</th>
                <th scope="col">{ui.benchmarks.columns.harness}</th>
                <th scope="col">{ui.benchmarks.columns.suite}</th>
                <th scope="col">{ui.benchmarks.columns.score}</th>
                <th scope="col">{ui.benchmarks.columns.costUsd}</th>
                <th scope="col">{ui.benchmarks.columns.latency}</th>
                <th scope="col">{ui.benchmarks.columns.tokens}</th>
                <th scope="col">{ui.benchmarks.columns.notes}</th>
              </tr>
            </thead>
            <tbody>
              {benchmarks.entries.map((entry) => (
                <tr key={`${entry.model}:${entry.harness}:${entry.suite}`}>
                  <th scope="row">{entry.model}</th>
                  <td data-label={ui.benchmarks.columns.harness}>{entry.harness}</td>
                  <td data-label={ui.benchmarks.columns.suite}>{entry.suite}</td>
                  <td data-label={ui.benchmarks.columns.score}>
                    <span className={`paper-benchmark-score${isPending ? ' paper-benchmark-score--pending' : ''}`}>{entry.score}</span>
                  </td>
                  <td data-label={ui.benchmarks.columns.costUsd}>{entry.costUsd ?? 'N/A'}</td>
                  <td data-label={ui.benchmarks.columns.latency}>{entry.latency ?? 'N/A'}</td>
                  <td data-label={ui.benchmarks.columns.tokens}>{entry.tokens ?? 'N/A'}</td>
                  <td data-label={ui.benchmarks.columns.notes}>{entry.notes ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </section>
  );
}
