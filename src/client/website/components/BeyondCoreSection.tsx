import { Brain, Cpu, Mic, TerminalSquare } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import type { LayerTabId, SiteCopy } from '../copy/types';
import { AppScreenshot } from './LandingVisuals';

function TabIcon({ id }: { id: LayerTabId }) {
  if (id === 'workspace') return <TerminalSquare size={14} aria-hidden="true" />;
  if (id === 'memory') return <Brain size={14} aria-hidden="true" />;
  if (id === 'models') return <Cpu size={14} aria-hidden="true" />;
  return <Mic size={14} aria-hidden="true" />;
}

export function BeyondCoreSection({ beyondCopy, reduced }: { beyondCopy: SiteCopy['landing']['beyond']; reduced: boolean }) {
  const [activeId, setActiveId] = useState<LayerTabId>(beyondCopy.tabs[0].id);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = beyondCopy.tabs.findIndex((tab) => tab.id === activeId);
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % beyondCopy.tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + beyondCopy.tabs.length) % beyondCopy.tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = beyondCopy.tabs.length - 1;
    if (nextIdx >= 0) {
      event.preventDefault();
      const target = beyondCopy.tabs[nextIdx];
      setActiveId(target.id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <section id={beyondCopy.id} className="lk-band lk-beyond-section">
      <div className="lk-shell">
        <div className="lk-section-head">
          <p className="lk-tag">
            <span className="lk-tag-dot" aria-hidden="true" />
            <span>{beyondCopy.tag}</span>
          </p>
          <div className="chapter-body">
            <h2 className={['anim-text', reduced ? '' : 'is-animated'].filter(Boolean).join(' ')}>{beyondCopy.title}</h2>
            <p>{beyondCopy.subtitle}</p>
          </div>
        </div>

        <div className="lk-tablist-wrap">
          <div className="lk-tablist" role="tablist" aria-label={beyondCopy.tablistLabel} onKeyDown={handleKeyDown}>
            {beyondCopy.tabs.map((tab, index) => {
              const selected = tab.id === activeId;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`beyond-tab-${tab.id}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className="lk-tab"
                  onClick={() => setActiveId(tab.id)}
                >
                  <TabIcon id={tab.id} />
                  <span>{tab.tabLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lk-tabpanels">
          {beyondCopy.tabs.map((tab) => {
            const selected = tab.id === activeId;
            return (
              <div key={tab.id} role="tabpanel" aria-labelledby={`beyond-tab-${tab.id}`} hidden={!selected} tabIndex={selected ? 0 : undefined}>
                <div className="lk-beyond-panel">
                  <div className="lk-beyond-copy">
                    <div className="lk-beyond-eyebrow-row">
                      <span className="lk-flow-badge">{tab.eyebrow}</span>
                      {tab.badge ? <span className="lk-optional-badge">{tab.badge}</span> : null}
                    </div>
                    <h3>{tab.title}</h3>
                    <p className="lk-beyond-summary">{tab.summary}</p>
                    <ul className="lk-beyond-list">
                      {tab.bullets.map((bullet) => (
                        <li key={bullet.label}>
                          <strong>{bullet.label}</strong>
                          <span>{bullet.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <figure className="lk-visual lk-beyond-visual">
                    <AppScreenshot assetKey={tab.visualKey} alt={tab.visualAlt} />
                  </figure>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
