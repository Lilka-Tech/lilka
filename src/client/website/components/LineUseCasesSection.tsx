import { ArrowRight, CheckCircle2, Code2, Film, RotateCcw, ShieldAlert, Wrench } from 'lucide-react';
import { useState } from 'react';
import { landingCopy } from '../copy/landing.pt';

type WorkflowId = 'engineering' | 'video';

function ReturnLoopArc({ fromIndex, toIndex, label }: { fromIndex: string; toIndex: string; label: string }) {
  const colCenterX: Record<string, number> = {
    '01': 125,
    '02': 375,
    '03': 625,
    '04': 875,
  };
  const startX = colCenterX[fromIndex] ?? 875;
  const endX = colCenterX[toIndex] ?? 125;
  const midXPercent = ((startX + endX) / 2 / 1000) * 100;

  return (
    <div className="lk-flow-arc-wrap">
      <svg className="lk-flow-arc-svg" viewBox="0 0 1000 68" fill="none" aria-hidden="true" focusable="false">
        <path
          d={`M ${startX} 64 V 32 C ${startX} 20 ${startX - 12} 14 ${startX - 24} 14 H ${endX + 24} C ${endX + 12} 14 ${endX} 20 ${endX} 32 V 60`}
          stroke="#CBD500"
          strokeWidth="1.5"
          strokeLinecap="square"
        />
        <path d={`M ${endX - 6} 52 L ${endX} 62 L ${endX + 6} 52`} stroke="#CBD500" strokeWidth="1.5" strokeLinecap="square" />
        <rect x={startX - 3} y="60" width="6" height="6" fill="#CBD500" />
      </svg>
      <div className="lk-flow-arc-pill" style={{ left: `${midXPercent}%` }}>
        <RotateCcw size={12} aria-hidden="true" />
        <code className="lk-flow-arc-code">send_task</code>
        <span>{label}</span>
      </div>
    </div>
  );
}

export function LineUseCasesSection({ reduced }: { reduced: boolean }) {
  const wf = landingCopy.workflowExamples;
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowId>('engineering');

  const activeExample = wf.examples.find((item) => item.id === activeWorkflow) ?? wf.examples[0];
  const filterOptions: { id: WorkflowId; label: string }[] = [
    { id: 'engineering', label: wf.filters.engineering },
    { id: 'video', label: wf.filters.video },
  ];

  return (
    <section id={wf.id} className="lk-band lk-workflows-section">
      <div className="lk-shell">
        <div className="lk-workflows-top">
          <div className="lk-workflows-head">
            <p className="lk-tag">
              <span className="lk-tag-dot" aria-hidden="true" />
              <span>{wf.tag}</span>
            </p>
            <div className="chapter-body">
              <h2 className={['anim-text', reduced ? '' : 'is-animated'].filter(Boolean).join(' ')}>{wf.title}</h2>
              {wf.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </div>

          <aside className="lk-contrast-grid" aria-label="Comparação entre fluxo manual e fluxo com Line">
            <article className="lk-contrast-card lk-contrast-card--manual">
              <div className="lk-contrast-card-head">
                <ShieldAlert size={15} aria-hidden="true" />
                <span>{wf.comparison.manualLabel}</span>
              </div>
              <p>{wf.comparison.manualBody}</p>
            </article>
            <article className="lk-contrast-card lk-contrast-card--line">
              <div className="lk-contrast-card-head">
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>{wf.comparison.lineLabel}</span>
              </div>
              <p>{wf.comparison.lineBody}</p>
            </article>
          </aside>
        </div>

        <div className="lk-workflows-toolbar">
          <fieldset className="lk-segmented" aria-label="Escolher fluxo de exemplo de Line">
            {filterOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`lk-segmented-btn${activeWorkflow === option.id ? ' is-active' : ''}`}
                aria-pressed={activeWorkflow === option.id}
                onClick={() => setActiveWorkflow(option.id)}
              >
                {option.label}
              </button>
            ))}
          </fieldset>
        </div>

        <div className="lk-blueprints-stack">
          {[activeExample].map((example) => (
            <article key={example.id} className="lk-flow-blueprint">
              <header className="lk-flow-blueprint-head">
                <div className="lk-flow-blueprint-title-wrap">
                  <div className="lk-flow-badge-row">
                    <span className="lk-flow-domain-icon" aria-hidden="true">
                      {example.id === 'engineering' ? <Code2 size={16} /> : <Film size={16} />}
                    </span>
                    <span className="lk-flow-badge">{example.badge}</span>
                  </div>
                  <h3>{example.title}</h3>
                  <p>{example.summary}</p>
                </div>

                <div className="lk-flow-diff-strip">
                  <div className="lk-flow-diff-item">
                    <span className="lk-flow-diff-label">{wf.labels.manualShort}</span>
                    <p>{example.manualContrast}</p>
                  </div>
                  <div className="lk-flow-diff-item is-auto">
                    <span className="lk-flow-diff-label">{wf.labels.autoShort}</span>
                    <p>{example.lineContrast}</p>
                  </div>
                </div>
              </header>

              <div className="lk-flow-schematic">
                <ReturnLoopArc fromIndex={example.returnLoop.fromIndex} toIndex={example.returnLoop.toIndex} label={example.returnLoop.label} />

                <ol className="lk-flow-rail" aria-label={`Sequência de stations da ${example.title}`}>
                  {example.stations.map((station, idx) => (
                    <li key={station.index} className={`lk-flow-node${station.isGate ? ' is-gate' : ''}`}>
                      <div className="lk-flow-node-box">
                        <div className="lk-flow-node-top">
                          <span className="lk-flow-node-index">{station.index}</span>
                          {station.isGate && <span className="lk-flow-gate-pill">Gate</span>}
                        </div>
                        <strong className="lk-flow-node-name">{station.name}</strong>
                        <span className="lk-flow-node-role">{station.role}</span>
                      </div>
                      {idx < example.stations.length - 1 && (
                        <span className="lk-flow-connector" aria-hidden="true">
                          <ArrowRight size={13} />
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>

              <ol className="lk-flow-stations">
                {example.stations.map((station) => (
                  <li key={station.index} className={`lk-station-detail${station.isGate ? ' is-gate' : ''}`}>
                    <div className="lk-station-detail-head">
                      <span className="lk-station-detail-num">{station.index}</span>
                      <div>
                        <h4>{station.name}</h4>
                        <span className="lk-station-detail-role">{station.role}</span>
                      </div>
                    </div>
                    <p className="lk-station-detail-desc">{station.description}</p>
                    <dl className="lk-station-meta">
                      <div className="lk-station-meta-row">
                        <dt>
                          <Wrench size={12} aria-hidden="true" />
                          <span>{wf.labels.scope}</span>
                        </dt>
                        <dd>{station.scope}</dd>
                      </div>
                      <div className="lk-station-meta-row">
                        <dt>
                          <ArrowRight size={12} aria-hidden="true" />
                          <span>{wf.labels.handoff}</span>
                        </dt>
                        <dd>{station.handoff}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ol>

              <footer className="lk-flow-footer">
                <div className="lk-flow-footer-block">
                  <div className="lk-flow-footer-label">
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>
                      {wf.labels.returnBadge}: {example.returnLoop.fromIndex} {example.returnLoop.fromName} → {example.returnLoop.toIndex}{' '}
                      {example.returnLoop.toName}
                    </span>
                  </div>
                  <p>{example.returnLoop.summary}</p>
                </div>
                <div className="lk-flow-footer-block is-outcome">
                  <div className="lk-flow-footer-label">
                    <CheckCircle2 size={13} aria-hidden="true" />
                    <span>{wf.labels.outcomeLabel}</span>
                  </div>
                  <p>{example.outcome}</p>
                </div>
              </footer>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
