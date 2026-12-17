import { useId, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ExplorationDossierCard.module.css';
import {
  type ExplorationDossierEvidence,
  type ExplorationDossierFinding,
  type ExplorationDossierPresentation,
  type ExplorationDossierTraceEntry,
  formatCitationRef,
  formatDurationCompact,
} from './exploration-dossier.helpers';

type DossierTab = 'findings' | 'decisions' | 'entities';

function resolveStatusLabel(status: ExplorationDossierPresentation['status']): string {
  if (status === 'completed') return uiText('exploration.dossier.status.completed');
  if (status === 'partial') return uiText('exploration.dossier.status.partial');
  return uiText('exploration.dossier.status.failed');
}

function CitationList({ citations }: { citations: ExplorationDossierFinding['citations'] }) {
  if (citations.length === 0) return null;
  return (
    <div className={styles.citationRow}>
      {citations.slice(0, 6).map((citation, cIdx) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: citations are immutable snapshots
        <span key={`${citation.ref}-${cIdx}`} className={styles.citationPill} title={citation.label ?? citation.ref}>
          {formatCitationRef(citation)}
        </span>
      ))}
    </div>
  );
}

function FindingItemCard({ finding }: { finding: ExplorationDossierFinding }) {
  return (
    <div className={styles.itemCard}>
      <div className={styles.itemTop}>
        <span className={styles.severity} data-severity={finding.severity}>
          {finding.severity}
        </span>
        <span className={styles.modelChip}>{finding.category}</span>
        <span className={styles.itemTitle}>{finding.title}</span>
        <span className={styles.relevanceMeta}>{Math.round(finding.confidence * 100)}%</span>
      </div>
      {finding.summary ? <div className={styles.itemSummary}>{finding.summary}</div> : null}
      <CitationList citations={finding.citations} />
    </div>
  );
}

function EvidenceItemCard({ item }: { item: ExplorationDossierEvidence }) {
  const pct = Math.max(0, Math.min(100, (item.relevanceScore / 4) * 100));
  return (
    <div className={styles.itemCard}>
      <div className={styles.itemTop}>
        <span className={styles.modelChip}>{item.toolId}</span>
        <span className={styles.itemSummary}>{item.summary}</span>
        <span className={styles.relevanceMeta} title={`${uiText('exploration.dossier.relevance')}: ${item.relevanceScore.toFixed(1)}/4`}>
          <span>{item.relevanceScore.toFixed(1)}/4</span>
          <span className={styles.relevanceTrack} aria-hidden="true">
            <span className={styles.relevanceFill} style={{ width: `${pct}%` }} />
          </span>
        </span>
      </div>
      <CitationList citations={item.citations} />
      {item.excerpt ? (
        <details className={styles.excerptDetails}>
          <summary className={styles.excerptSummary}>{uiText('exploration.dossier.viewExcerpt')}</summary>
          <pre className={styles.excerptPre}>{item.excerpt}</pre>
        </details>
      ) : null}
    </div>
  );
}

function formatTraceEntryDetail(entry: ExplorationDossierTraceEntry): string {
  const meta: string[] = [];
  if (entry.toolId) meta.push(entry.toolId);
  if (entry.confidence !== undefined) meta.push(`conf ${(entry.confidence * 100).toFixed(0)}%`);
  if (entry.stopProbability !== undefined) meta.push(`stop ${(entry.stopProbability * 100).toFixed(0)}%`);
  if (entry.beamSize !== undefined) meta.push(`beam ${entry.beamSize}`);
  if (entry.shardCount !== undefined) meta.push(`shards ${entry.shardCount}`);
  if (entry.outcome) meta.push(entry.outcome);
  return meta.join(' · ');
}

function FindingsTabPanel({ idPrefix, presentation }: { idPrefix: string; presentation: ExplorationDossierPresentation }) {
  return (
    <section id={`${idPrefix}-panel-findings`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-findings`} className={styles.panel}>
      {presentation.findings.length > 0 ? (
        <div className={styles.sectionList}>
          {presentation.findings.map((finding) => (
            <FindingItemCard key={finding.id} finding={finding} />
          ))}
        </div>
      ) : (
        <div className={styles.emptyText}>{uiText('exploration.dossier.noFindings')}</div>
      )}
      {presentation.evidence.length > 0 ? (
        <div className={styles.sectionList}>
          {presentation.evidence.map((item) => (
            <EvidenceItemCard key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <div className={styles.emptyText}>{uiText('exploration.dossier.noEvidence')}</div>
      )}
    </section>
  );
}

function DecisionsTabPanel({ idPrefix, trace }: { idPrefix: string; trace: readonly ExplorationDossierTraceEntry[] }) {
  return (
    <section id={`${idPrefix}-panel-decisions`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-decisions`} className={styles.panel}>
      {trace.length > 0 ? (
        <div className={styles.sectionList}>
          {trace.map((entry) => {
            const detail = formatTraceEntryDetail(entry);
            return (
              <div key={entry.sequence} className={styles.traceRow}>
                <span className={styles.traceStep}>#{entry.step}</span>
                <span className={styles.traceKind}>{entry.kind}</span>
                <span className={styles.traceDetail} title={detail}>
                  {detail}
                </span>
                <span className={styles.traceDuration}>{formatDurationCompact(entry.durationMs)}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={styles.emptyText}>{uiText('exploration.dossier.noTrace')}</div>
      )}
    </section>
  );
}

function EntitiesTabPanel({
  idPrefix,
  entityEntries,
  stopReason,
  providerCalls,
}: {
  idPrefix: string;
  entityEntries: ReadonlyArray<[string, number]>;
  stopReason: string;
  providerCalls: number;
}) {
  return (
    <section id={`${idPrefix}-panel-entities`} role="tabpanel" aria-labelledby={`${idPrefix}-tab-entities`} className={styles.panel}>
      {entityEntries.length > 0 ? (
        <div className={styles.entityGrid}>
          {entityEntries.map(([kind, count]) => (
            <span key={kind} className={styles.entityPill}>
              <span className={styles.entityKind}>{kind}</span>
              <span className={styles.entityCount}>{count}</span>
            </span>
          ))}
        </div>
      ) : (
        <div className={styles.emptyText}>{uiText('exploration.dossier.noEntities')}</div>
      )}
      <div className={styles.footerMeta}>
        <span>
          {uiText('exploration.dossier.stopReason')}: <code>{stopReason}</code>
        </span>
        <span>{uiText('exploration.dossier.calls', { count: providerCalls })}</span>
      </div>
    </section>
  );
}

export function ExplorationDossierCard({
  presentation,
  defaultOpen = true,
  hasError = false,
}: {
  presentation: ExplorationDossierPresentation;
  defaultOpen?: boolean;
  hasError?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [activeTab, setActiveTab] = useState<DossierTab>('findings');
  const idPrefix = useId();
  const entityEntries = Object.entries(presentation.entityPoolStats).sort((a, b) => b[1] - a[1]);
  const totalEntities = entityEntries.reduce((sum, [, count]) => sum + count, 0);
  const tabs: Array<{ id: DossierTab; label: string; count: number }> = [
    { id: 'findings', label: uiText('exploration.dossier.tab.findings'), count: presentation.findings.length + presentation.evidence.length },
    { id: 'decisions', label: uiText('exploration.dossier.tab.decisions'), count: presentation.trace.length },
    { id: 'entities', label: uiText('exploration.dossier.tab.entities'), count: totalEntities },
  ];

  return (
    <div
      className={styles.card}
      data-exploration-dossier-card="true"
      data-status={presentation.status}
      data-error={hasError || presentation.status === 'failed' ? 'true' : 'false'}
    >
      <button
        type="button"
        className={styles.header}
        data-collapsed={!open}
        aria-expanded={open}
        aria-label={uiText('exploration.dossier.toggle', { objective: presentation.objective || uiText('exploration.dossier.title') })}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.s1Badge} aria-hidden="true">
          S1
        </span>
        <span className={styles.statusBadge} data-status={presentation.status}>
          {resolveStatusLabel(presentation.status)}
        </span>
        <span className={styles.titleGroup}>
          <span className={styles.objective} title={presentation.objective}>
            {presentation.objective || uiText('exploration.dossier.title')}
          </span>
          <span className={styles.modelChip} title={`${presentation.providerName}/${presentation.modelName}`}>
            {presentation.modelName}
          </span>
        </span>
        <span className={styles.metrics} aria-hidden="true">
          <span>{uiText('exploration.dossier.steps', { count: presentation.metrics.steps })}</span>
          <span>{uiText('exploration.dossier.probes', { count: presentation.metrics.toolExecutions })}</span>
          <span>{uiText('exploration.dossier.findingsCount', { count: presentation.metrics.findingCount })}</span>
          <span>{formatDurationCompact(presentation.metrics.durationMs)}</span>
        </span>
        <Icon name="Chev" size="sm" className={styles.chevron} data-open={open} />
      </button>

      {open ? (
        <>
          <div className={styles.tabBar} role="tablist" aria-label={uiText('exploration.dossier.title')}>
            {tabs.map((tab) => (
              <button
                key={tab.id}
                id={`${idPrefix}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-controls={`${idPrefix}-panel-${tab.id}`}
                className={styles.tabButton}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                <span className={styles.tabCount}>{tab.count}</span>
              </button>
            ))}
          </div>
          {activeTab === 'findings' ? <FindingsTabPanel idPrefix={idPrefix} presentation={presentation} /> : null}
          {activeTab === 'decisions' ? <DecisionsTabPanel idPrefix={idPrefix} trace={presentation.trace} /> : null}
          {activeTab === 'entities' ? (
            <EntitiesTabPanel
              idPrefix={idPrefix}
              entityEntries={entityEntries}
              stopReason={presentation.stopReason}
              providerCalls={presentation.metrics.providerCalls}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
