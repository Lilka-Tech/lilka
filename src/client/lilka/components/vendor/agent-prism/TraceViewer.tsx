import {
  collectErrorSpans,
  extractSpanError,
  filterSpansRecursively,
  findTimeRange,
  flattenSpans,
  formatDuration,
  getDurationMs,
  getTimelineData,
  getTokenUsageEntries,
  getTotalCost,
  getTotalTokens,
  toPlainAttributeValue,
} from '@evilmartians/agent-prism-data';
import type { TraceSpan, TraceSpanCategory } from '@evilmartians/agent-prism-types';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CodeBlock } from '@/client/lilka/components/vendor/ai-elements';
import styles from './agent-prism.module.css';

export interface AgentPrismTraceViewerProps {
  spans: TraceSpan[];
  defaultExpandAll?: boolean;
  emptyText?: string;
}

type CategoryFilter = 'all' | 'llm' | 'tool' | 'agent' | 'error';
type DetailsTab = 'io' | 'thinking' | 'attributes' | 'raw';

function categoryBadge(type: TraceSpanCategory, isError: boolean): { label: string; className: string } {
  if (isError) return { label: 'ERR', className: styles.catError };
  switch (type) {
    case 'llm_call':
      return { label: 'LLM', className: styles.catLlm };
    case 'tool_execution':
      return { label: 'TOOL', className: styles.catTool };
    case 'agent_invocation':
    case 'chain_operation':
    case 'create_agent':
      return { label: 'STEP', className: styles.catAgent };
    default:
      return { label: 'EVT', className: styles.catEvent };
  }
}

function matchesCategory(span: TraceSpan, filter: CategoryFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'error') return span.status === 'error';
  if (filter === 'llm') return span.type === 'llm_call';
  if (filter === 'tool') return span.type === 'tool_execution';
  if (filter === 'agent') return span.type === 'agent_invocation' || span.type === 'chain_operation';
  return true;
}

function filterTreeByCategory(spans: TraceSpan[], filter: CategoryFilter): TraceSpan[] {
  if (filter === 'all') return spans;
  const result: TraceSpan[] = [];
  for (const span of spans) {
    const filteredChildren = span.children ? filterTreeByCategory(span.children, filter) : [];
    if (matchesCategory(span, filter) || filteredChildren.length > 0) {
      result.push({
        ...span,
        children: filteredChildren.length > 0 ? filteredChildren : undefined,
      });
    }
  }
  return result;
}

function prettyPayload(raw?: string): { text: string; language: string } | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return { text: JSON.stringify(parsed, null, 2), language: 'json' };
  } catch {
    return { text: raw, language: 'text' };
  }
}

interface FlatRow {
  span: TraceSpan;
  depth: number;
  hasChildren: boolean;
}

function buildVisibleRows(spans: TraceSpan[], collapsed: Set<string>, depth = 0): FlatRow[] {
  const rows: FlatRow[] = [];
  for (const span of spans) {
    const hasChildren = Boolean(span.children && span.children.length > 0);
    rows.push({ span, depth, hasChildren });
    if (span.children && span.children.length > 0 && !collapsed.has(span.id)) {
      rows.push(...buildVisibleRows(span.children, collapsed, depth + 1));
    }
  }
  return rows;
}

export function AgentPrismTraceViewer({
  spans,
  defaultExpandAll = true,
  emptyText = 'Nenhum trace registrado para esta execução.',
}: AgentPrismTraceViewerProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    if (defaultExpandAll) return new Set();
    return new Set(
      flattenSpans(spans)
        .filter((s) => s.children?.length)
        .map((s) => s.id),
    );
  });
  const [selectedId, setSelectedId] = useState<string | null>(() => spans[0]?.id ?? null);
  const [activeTab, setActiveTab] = useState<DetailsTab>('io');

  const filteredSpans = useMemo(() => {
    const byCategory = filterTreeByCategory(spans, filter);
    return search.trim() ? filterSpansRecursively(byCategory, search.trim()) : byCategory;
  }, [spans, filter, search]);

  const flatAll = useMemo(() => flattenSpans(spans), [spans]);
  const visibleRows = useMemo(() => buildVisibleRows(filteredSpans, collapsed), [filteredSpans, collapsed]);
  const timeRange = useMemo(() => findTimeRange(spans), [spans]);
  const errorSpans = useMemo(() => collectErrorSpans(spans), [spans]);
  const totalTokens = useMemo(() => flatAll.reduce((sum, span) => sum + (span.tokenUsage ? getTotalTokens(span.tokenUsage) : 0), 0), [flatAll]);
  const totalCost = useMemo(() => flatAll.reduce((sum, span) => sum + (span.tokenUsage ? getTotalCost(span.tokenUsage) : 0), 0), [flatAll]);
  const totalDurationMs = Math.max(0, timeRange.maxEnd - timeRange.minStart);

  const selectedSpan = useMemo(() => {
    const inVisible = visibleRows.find((row) => row.span.id === selectedId)?.span;
    if (inVisible) return inVisible;
    return visibleRows[0]?.span ?? flatAll[0] ?? null;
  }, [flatAll, selectedId, visibleRows]);

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => setCollapsed(new Set(flatAll.filter((s) => s.children?.length).map((s) => s.id)));

  if (spans.length === 0) {
    return <div className={styles.emptyPane}>{emptyText}</div>;
  }

  const selectedError = selectedSpan ? extractSpanError(selectedSpan) : null;
  const selectedUsageRows = selectedSpan?.tokenUsage ? getTokenUsageEntries(selectedSpan.tokenUsage) : [];
  const formattedInput = prettyPayload(selectedSpan?.input);
  const formattedOutput = prettyPayload(selectedSpan?.output);
  const hasThinking = Boolean(selectedSpan?.reasoning?.content?.trim() || selectedSpan?.reasoning?.tokens);

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarGroup}>
          <div className={styles.searchWrap}>
            <Search size={12} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              className={styles.searchInput}
              aria-label="Filtrar spans do trace"
              placeholder="Buscar span, tool, modelo..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {(
            [
              ['all', 'Todos'],
              ['llm', 'Modelo'],
              ['tool', 'Tools'],
              ['agent', 'Stations'],
              ['error', `Erros (${errorSpans.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={filter === id ? `${styles.filterChip} ${styles.filterChipActive}` : styles.filterChip}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
          <button type="button" className={styles.filterChip} onClick={expandAll}>
            Expandir
          </button>
          <button type="button" className={styles.filterChip} onClick={collapseAll}>
            Recolher
          </button>
        </div>

        <div className={styles.summaryStats}>
          <span>{flatAll.length} spans</span>
          {totalDurationMs > 0 ? <span>· {formatDuration(totalDurationMs)}</span> : null}
          {totalTokens > 0 ? <span>· {totalTokens.toLocaleString()} tok</span> : null}
          {totalCost > 0 ? <span>· ${totalCost.toFixed(4)}</span> : null}
          {errorSpans.length > 0 ? <span className={styles.statError}>· {errorSpans.length} erro(s)</span> : null}
        </div>
      </div>

      <div className={styles.splitLayout}>
        <div className={styles.treePane}>
          <div className={styles.treeHeader}>
            <span>Span / Operação</span>
            <span>Timeline</span>
            <span>Dur.</span>
          </div>
          <div className={styles.treeScroll} role="tree" aria-label="Árvore de traces">
            {visibleRows.length === 0 ? (
              <div className={styles.emptyPane}>Nenhum span corresponde ao filtro.</div>
            ) : (
              visibleRows.map(({ span, depth, hasChildren }) => {
                const isSelected = selectedSpan?.id === span.id;
                const isError = span.status === 'error';
                const badge = categoryBadge(span.type, isError);
                const durationMs = getDurationMs(span);
                const timeline = getTimelineData({
                  spanCard: span,
                  minStart: timeRange.minStart,
                  maxEnd: timeRange.maxEnd,
                });
                const barClass = [
                  styles.waterfallBar,
                  isError
                    ? styles.waterfallBarError
                    : span.status === 'pending'
                      ? styles.waterfallBarPending
                      : span.type === 'tool_execution'
                        ? styles.waterfallBarTool
                        : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const isCollapsed = collapsed.has(span.id);

                return (
                  <div
                    key={span.id}
                    role="treeitem"
                    aria-selected={isSelected}
                    tabIndex={0}
                    className={isSelected ? `${styles.spanRow} ${styles.spanRowSelected}` : styles.spanRow}
                    onClick={() => setSelectedId(span.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedId(span.id);
                      }
                    }}
                  >
                    <div className={styles.spanLabelCell}>
                      {depth > 0 ? <span aria-hidden="true" className={styles.indentSpacer} style={{ width: `${Math.min(depth, 6) * 14}px` }} /> : null}
                      {hasChildren ? (
                        <button
                          type="button"
                          className={styles.expandBtn}
                          aria-label={isCollapsed ? 'Expandir filhos' : 'Recolher filhos'}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleCollapse(span.id);
                          }}
                        >
                          {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                        </button>
                      ) : (
                        <span className={styles.expandPlaceholder} aria-hidden="true" />
                      )}
                      <span className={`${styles.categoryTag} ${badge.className}`}>{badge.label}</span>
                      <span className={isError ? `${styles.spanTitle} ${styles.spanTitleError}` : styles.spanTitle} title={span.title}>
                        {span.title}
                      </span>
                    </div>

                    <div className={styles.waterfallTrack} aria-hidden="true">
                      <div
                        className={barClass}
                        style={{
                          left: `${Math.max(0, Math.min(96, timeline.startPercent))}%`,
                          width: `${Math.max(3, Math.min(100 - timeline.startPercent, timeline.widthPercent))}%`,
                        }}
                      />
                    </div>

                    <span className={styles.durationCell}>{formatDuration(durationMs)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className={styles.detailsPane}>
          {selectedSpan ? (
            <>
              <div className={styles.detailsHeader}>
                <div className={styles.detailsTitleRow}>
                  <span className={styles.detailsTitle}>{selectedSpan.title}</span>
                  <span className={`${styles.categoryTag} ${categoryBadge(selectedSpan.type, selectedSpan.status === 'error').className}`}>
                    {selectedSpan.type}
                  </span>
                </div>
                <div className={styles.detailsMetaRow}>
                  <span>status: {selectedSpan.status}</span>
                  <span>· dur: {formatDuration(getDurationMs(selectedSpan))}</span>
                  <span>· início: {selectedSpan.startTime.toLocaleTimeString()}</span>
                </div>
              </div>

              <div className={styles.tabsBar} role="tablist" aria-label="Detalhes do span">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'io'}
                  className={activeTab === 'io' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                  onClick={() => setActiveTab('io')}
                >
                  Input / Output
                </button>
                {hasThinking ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'thinking'}
                    className={activeTab === 'thinking' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                    onClick={() => setActiveTab('thinking')}
                  >
                    Thinking
                  </button>
                ) : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'attributes'}
                  className={activeTab === 'attributes' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                  onClick={() => setActiveTab('attributes')}
                >
                  Atributos & Uso
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'raw'}
                  className={activeTab === 'raw' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                  onClick={() => setActiveTab('raw')}
                >
                  Raw
                </button>
              </div>

              <div className={styles.detailsBody}>
                {selectedError?.message ? <div className={styles.errorBox}>{selectedError.message}</div> : null}

                {activeTab === 'io' ? (
                  <>
                    {formattedInput ? (
                      <div>
                        <div className={styles.sectionTitle}>{selectedSpan.type === 'llm_call' ? 'Contexto / Mensagens Enviadas ao Modelo' : 'Input'}</div>
                        <CodeBlock code={formattedInput.text} language={formattedInput.language} />
                      </div>
                    ) : null}
                    {formattedOutput ? (
                      <div>
                        <div className={styles.sectionTitle}>Output</div>
                        <CodeBlock code={formattedOutput.text} language={formattedOutput.language} />
                      </div>
                    ) : null}
                    {!formattedInput && !formattedOutput ? (
                      <div className={styles.emptyPane}>Este span não possui payload de input/output registrado.</div>
                    ) : null}
                  </>
                ) : null}

                {activeTab === 'thinking' && hasThinking ? (
                  <div>
                    <div className={styles.sectionTitle}>
                      Raciocínio do modelo{selectedSpan.reasoning?.tokens ? ` · ${selectedSpan.reasoning.tokens} tokens` : ''}
                    </div>
                    <pre className={styles.thinkingPre}>{selectedSpan.reasoning?.content || '(Reasoning tokens reportados sem texto visível)'}</pre>
                  </div>
                ) : null}

                {activeTab === 'attributes' ? (
                  <>
                    {selectedUsageRows.length > 0 ? (
                      <div>
                        <div className={styles.sectionTitle}>Uso de Tokens e Custo</div>
                        <table className={styles.kvTable}>
                          <tbody>
                            {selectedUsageRows.map((row) => (
                              <tr key={row.type}>
                                <th>{row.type}</th>
                                <td>
                                  {row.tokens.toLocaleString()} tok
                                  {typeof row.cost === 'number' ? ` · $${row.cost.toFixed(5)}` : ''}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {selectedSpan.attributes && selectedSpan.attributes.length > 0 ? (
                      <div>
                        <div className={styles.sectionTitle}>Atributos do Span</div>
                        <table className={styles.kvTable}>
                          <tbody>
                            {selectedSpan.attributes.map((attr) => (
                              <tr key={attr.key}>
                                <th>{attr.key}</th>
                                <td>{String(toPlainAttributeValue(attr.value) ?? '')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className={styles.emptyPane}>Sem atributos adicionais registrados.</div>
                    )}
                  </>
                ) : null}

                {activeTab === 'raw' ? <CodeBlock code={selectedSpan.raw.join('\n\n') || JSON.stringify(selectedSpan, null, 2)} language="json" /> : null}
              </div>
            </>
          ) : (
            <div className={styles.emptyPane}>Selecione um span na árvore para inspecionar.</div>
          )}
        </div>
      </div>
    </div>
  );
}
