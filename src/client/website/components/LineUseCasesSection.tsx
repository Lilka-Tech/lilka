import { ArrowRight, CheckCircle2, GitPullRequest, RotateCcw, ShieldCheck, Wrench } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import type { LineFlowId, SiteCopy } from '../copy/types';
import { AppScreenshot } from './LandingVisuals';

function ReturnLoopArc({ fromIndex, toIndex, label }: { fromIndex: string; toIndex: string; label: string }) {
  const colCenterX: Record<string, number> = {
    '01': 125,
    '02': 375,
    '03': 625,
    '04': 875,
  };
  const startX = colCenterX[fromIndex] ?? 625;
  const endX = colCenterX[toIndex] ?? 375;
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

export function LineUseCasesSection({ linesCopy, reduced }: { linesCopy: SiteCopy['landing']['lines']; reduced: boolean }) {
  const [activeId, setActiveId] = useState<LineFlowId>(linesCopy.flows[0].id);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = linesCopy.flows.findIndex((flow) => flow.id === activeId);
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % linesCopy.flows.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + linesCopy.flows.length) % linesCopy.flows.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = linesCopy.flows.length - 1;
    if (nextIdx >= 0) {
      event.preventDefault();
      const target = linesCopy.flows[nextIdx];
      setActiveId(target.id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <section id={linesCopy.id} className="lk-band lk-workflows-section">
      <div className="lk-shell">
        <div className="lk-section-head">
          <p className="lk-tag">
            <span className="lk-tag-dot" aria-hidden="true" />
            <span>{linesCopy.tag}</span>
          </p>
          <div className="chapter-body">
            <h2 className={['anim-text', reduced ? '' : 'is-animated'].filter(Boolean).join(' ')}>{linesCopy.title}</h2>
            <p>{linesCopy.subtitle}</p>
            <p className="lk-domain-note">{linesCopy.domainNote}</p>
          </div>
        </div>

        <div className="lk-tablist-wrap">
          <div className="lk-tablist" role="tablist" aria-label={linesCopy.tablistLabel} onKeyDown={handleKeyDown}>
            {linesCopy.flows.map((flow, index) => {
              const selected = flow.id === activeId;
              return (
                <button
                  key={flow.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`line-tab-${flow.id}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className="lk-tab"
                  onClick={() => setActiveId(flow.id)}
                >
                  {flow.id === 'feature-delivery' ? <GitPullRequest size={14} aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
                  <span>{flow.tabLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lk-tabpanels">
          {linesCopy.flows.map((flow) => {
            const selected = flow.id === activeId;
            return (
              <div key={flow.id} role="tabpanel" aria-labelledby={`line-tab-${flow.id}`} hidden={!selected} tabIndex={selected ? 0 : undefined}>
                <article className="lk-flow-blueprint">
                  <header className="lk-flow-blueprint-head">
                    <div className="lk-flow-blueprint-title-wrap">
                      <span className="lk-flow-badge">{flow.badge}</span>
                      <h3>{flow.title}</h3>
                      <p>{flow.summary}</p>
                    </div>
                  </header>

                  <div className="lk-flow-schematic">
                    <ReturnLoopArc fromIndex={flow.returnLoop.fromIndex} toIndex={flow.returnLoop.toIndex} label={flow.returnLoop.label} />
                    <ol className="lk-flow-rail" aria-label={flow.title}>
                      {flow.stations.map((station, idx) => (
                        <li key={station.index} className={`lk-flow-node${station.gateKind ? ' is-gate' : ''}`}>
                          <div className="lk-flow-node-box">
                            <div className="lk-flow-node-top">
                              <span className="lk-flow-node-index">{station.index}</span>
                              {station.gateKind === 'quality' ? <span className="lk-flow-gate-pill">{linesCopy.labels.gateBadge}</span> : null}
                              {station.gateKind === 'human' ? <span className="lk-flow-gate-pill is-human">{linesCopy.labels.humanGateBadge}</span> : null}
                            </div>
                            <strong className="lk-flow-node-name">{station.name}</strong>
                            <span className="lk-flow-node-role">{station.role}</span>
                          </div>
                          {idx < flow.stations.length - 1 ? (
                            <span className="lk-flow-connector" aria-hidden="true">
                              <ArrowRight size={13} />
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </div>

                  <ol className="lk-flow-stations">
                    {flow.stations.map((station) => (
                      <li key={station.index} className={`lk-station-detail${station.gateKind ? ' is-gate' : ''}`}>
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
                              <span>{linesCopy.labels.scope}</span>
                            </dt>
                            <dd>{station.scope}</dd>
                          </div>
                          <div className="lk-station-meta-row">
                            <dt>
                              <ArrowRight size={12} aria-hidden="true" />
                              <span>{linesCopy.labels.handoff}</span>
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
                          {linesCopy.labels.loopBadge}: {flow.returnLoop.fromIndex} {flow.returnLoop.fromName} → {flow.returnLoop.toIndex}{' '}
                          {flow.returnLoop.toName}
                        </span>
                      </div>
                      <p>{flow.returnLoop.summary}</p>
                    </div>
                    <div className="lk-flow-footer-block is-outcome">
                      <div className="lk-flow-footer-label">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        <span>{linesCopy.labels.outcomeLabel}</span>
                      </div>
                      <p>{flow.outcome}</p>
                    </div>
                  </footer>
                </article>
              </div>
            );
          })}
        </div>

        <figure className="lk-visual lk-visual--workflow">
          <AppScreenshot assetKey="workflow" alt={linesCopy.visualAlt} />
        </figure>
      </div>
    </section>
  );
}
