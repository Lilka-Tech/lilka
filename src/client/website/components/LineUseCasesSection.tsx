import { ArrowRight, CheckCircle2, Code2, Film, RotateCcw, ShieldAlert, Wrench } from 'lucide-react';
import { useId, useState } from 'react';
import { landingCopy } from '../copy/landing.pt';

type WorkflowId = 'engineering' | 'video';

/**
 * Architectural return-loop SVG conduit spanning exact station column centers
 * in a 4-column schematic rail (centers at 12.5%, 37.5%, 62.5%, 87.5%).
 */
function ReturnLoopArc({ fromIndex, toIndex, label }: { fromIndex: string; toIndex: string; label: string }) {
  const gradientId = useId();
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
      <svg className="lk-flow-arc-svg" viewBox="0 0 1000 76" fill="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradientId} x1={startX} y1="24" x2={endX} y2="68" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.55" />
            <stop offset="50%" stopColor="#F1F5F9" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#E2E8F0" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <path
          d={`M ${startX} 72 V 38 C ${startX} 24 ${startX - 14} 18 ${startX - 28} 18 H ${endX + 28} C ${endX + 14} 18 ${endX} 24 ${endX} 38 V 68`}
          stroke={`url(#${gradientId})`}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d={`M ${endX - 7} 58 L ${endX} 69 L ${endX + 7} 58`} stroke="#F1F5F9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={startX} cy="71" r="3.2" fill="#CBD5E1" />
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
        {/* Header & Manual vs. Automated Line Contrast */}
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

        {/* Modern Segmented Domain Switcher (2 Separate Views) */}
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

        {/* Active Architectural Line Blueprint */}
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

              {/* Architectural Schematic Rail with Explicit Return-Loop Arc */}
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

              {/* Detailed Station Breakdown Grid */}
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

              {/* Loop & Outcome Footer */}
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
