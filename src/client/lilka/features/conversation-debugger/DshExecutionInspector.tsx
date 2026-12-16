import { formatDuration } from '@evilmartians/agent-prism-data';
import { type KeyboardEvent, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CodeBlock } from '@/client/lilka/components/vendor/ai-elements';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './DshExecutionInspector.module.css';
import { buildDshInspectorTimeline, type DshHookMutation, type DshTimelineNode } from './dshInspectorModel';
import type { LilkaContextSnapshotLike, LilkaResponsePartBatchLike, LilkaTraceEventLike } from './lilkaTraceToAgentPrism';

export interface DshExecutionInspectorProps {
  events: LilkaTraceEventLike[];
  snapshots?: LilkaContextSnapshotLike[];
  responsePartBatches?: LilkaResponsePartBatchLike[];
  records?: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  task?: TaskLike | null;
  originalTaskInput?: string | null;
  focusMessageId?: string | null;
  emptyText?: string;
}

type CategoryFilter = 'all' | 'hook' | 'llm' | 'tool' | 'error';
type DetailsTab = 'primary' | 'deep' | 'secondary' | 'metrics' | 'raw';

function captureLevelMeta(level?: string | null): { label: string; description: string; tone: 'exact' | 'logical' | 'reconstructed' } {
  if (level === 'exact_transport') {
    return {
      label: 'Transporte exato (HTTP JSON)',
      description: 'JSON exato serializado e enviado pela rede ao provider do modelo.',
      tone: 'exact',
    };
  }
  if (level === 'reconstructed_from_history') {
    return {
      label: 'Reconstruído do histórico (importado)',
      description: 'Conversa importada de .agents/ sem registro HTTP de transporte. Novas gerações capturam o JSON exato enviado ao provider.',
      tone: 'reconstructed',
    };
  }
  return {
    label: 'Payload lógico (SDK)',
    description: 'Contexto completo preparado pelo Lilka (system prompt, histórico, instruções e tools) enviado ao SDK do modelo.',
    tone: 'logical',
  };
}

function formatByteSize(text: string): string {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

interface FlatRow {
  node: DshTimelineNode;
  depth: number;
  hasChildren: boolean;
}

function prettyJson(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function nodeMatchesFilter(node: DshTimelineNode, filter: CategoryFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'error') return node.status === 'error' || node.status === 'blocked';
  return node.kind === filter;
}

function nodeMatchesQuery(node: DshTimelineNode, q: string): boolean {
  if (!q) return true;
  const hay = [
    node.title,
    node.subtitle ?? '',
    node.badgeText ?? '',
    node.hook?.hookRef ?? '',
    node.hook?.eventName ?? '',
    node.llm?.modelName ?? '',
    node.tool?.toolName ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

function filterTree(nodes: DshTimelineNode[], filter: CategoryFilter, query: string): DshTimelineNode[] {
  const result: DshTimelineNode[] = [];
  for (const node of nodes) {
    const filteredChildren = node.children ? filterTree(node.children, filter, query) : [];
    if ((nodeMatchesFilter(node, filter) && nodeMatchesQuery(node, query)) || filteredChildren.length > 0) {
      result.push({
        ...node,
        children: filteredChildren.length > 0 ? filteredChildren : undefined,
      });
    }
  }
  return result;
}

function buildRows(nodes: DshTimelineNode[], collapsed: Set<string>, depth = 0): FlatRow[] {
  const rows: FlatRow[] = [];
  for (const node of nodes) {
    const hasChildren = Boolean(node.children?.length);
    rows.push({ node, depth, hasChildren });
    if (hasChildren && !collapsed.has(node.id) && node.children) {
      rows.push(...buildRows(node.children, collapsed, depth + 1));
    }
  }
  return rows;
}

function categoryMeta(node: DshTimelineNode): { label: string; className: string } {
  if (node.status === 'error') return { label: 'ERR', className: styles.catError };
  switch (node.kind) {
    case 'hook':
      return { label: 'HOOK', className: node.status === 'blocked' ? styles.catError : styles.catHook };
    case 'llm':
      return { label: 'LLM', className: styles.catLlm };
    case 'tool':
      return { label: 'TOOL', className: styles.catTool };
    case 'station':
      return { label: 'STATION', className: styles.catStation };
    default:
      return { label: 'EVT', className: styles.catEvent };
  }
}

function mutationLabel(mutation: DshHookMutation): string {
  switch (mutation.kind) {
    case 'context.append':
      return `Injeção de contexto · ${mutation.section ?? 'context'}`;
    case 'memory.inject':
      return `Injeção de memória · ${mutation.section ?? 'memory'}`;
    case 'context.replace':
      return `Substituição · ${mutation.target ?? 'context'}`;
    case 'tool.input.patch':
      return `Alteração em toolInput (${(mutation.patchedKeys ?? []).join(', ') || 'campos'})`;
    case 'tool.output.patch':
      return mutation.recovered ? 'Recuperação de erro (fallbackOutput)' : 'Alteração em toolOutput';
    case 'metadata.patch':
      return `Alteração em metadata (${(mutation.patchedKeys ?? []).join(', ') || 'campos'})`;
    case 'block':
      return 'Execução bloqueada pelo hook';
    case 'reaction.dispatch':
      return `Reação disparada · ${mutation.target ?? ''}`;
    default:
      return mutation.kind;
  }
}

export function DshExecutionInspector({
  events,
  snapshots = [],
  responsePartBatches = [],
  records = [],
  messages = [],
  task = null,
  originalTaskInput = null,
  focusMessageId = null,
  emptyText = 'Nenhum evento de execução registrado ainda.',
}: DshExecutionInspectorProps) {
  const model = useMemo(
    () =>
      buildDshInspectorTimeline({
        events,
        snapshots,
        responsePartBatches,
        records,
        messages,
        task,
        originalTaskInput,
        focusMessageId,
      }),
    [events, focusMessageId, messages, originalTaskInput, records, responsePartBatches, snapshots, task],
  );

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | null>(() => model.initialSelectedId);
  const [activeTab, setActiveTab] = useState<DetailsTab>('primary');
  const [llmJsonMode, setLlmJsonMode] = useState<'json' | 'structured'>('json');
  const [selectedRequestStepIndex, setSelectedRequestStepIndex] = useState<number>(0);
  const [deepJsonQuery, setDeepJsonQuery] = useState('');
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  useEffect(() => {
    if (focusMessageId && model.initialSelectedId) {
      setSelectedId(model.initialSelectedId);
      setActiveTab('primary');
      setSelectedRequestStepIndex(0);
    }
  }, [focusMessageId, model.initialSelectedId]);

  const filteredNodes = useMemo(() => filterTree(model.nodes, filter, search.trim().toLowerCase()), [filter, model.nodes, search]);
  const visibleRows = useMemo(() => buildRows(filteredNodes, collapsed), [collapsed, filteredNodes]);

  const selectedNode = useMemo(() => {
    return visibleRows.find((r) => r.node.id === selectedId)?.node ?? visibleRows[0]?.node ?? model.nodes[0] ?? null;
  }, [model.nodes, selectedId, visibleRows]);

  const handleSelectNode = (nodeId: string) => {
    setSelectedId(nodeId);
    setActiveTab('primary');
    setSelectedRequestStepIndex(0);
    setDeepJsonQuery('');
  };

  const handleRailKeyDown = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.key === 'ArrowDown' && index < visibleRows.length - 1) {
      event.preventDefault();
      handleSelectNode(visibleRows[index + 1]!.node.id);
    } else if (event.key === 'ArrowUp' && index > 0) {
      event.preventDefault();
      handleSelectNode(visibleRows[index - 1]!.node.id);
    }
  };

  const copyText = async (tag: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTag(tag);
      setTimeout(() => setCopiedTag((current) => (current === tag ? null : current)), 1_500);
    } catch {
      /* clipboard may be unavailable */
    }
  };

  if (model.nodes.length === 0) {
    return <div className={styles.emptyPane}>{emptyText}</div>;
  }

  const totalRange = Math.max(1, model.maxEndMs - model.minStartMs);

  return (
    <div className={styles.root} data-dsh-inspector="true">
      <div className={styles.ribbon}>
        <div className={styles.ribbonGroup}>
          <div className={styles.searchWrap}>
            <Icon name="Search" size="sm" className={styles.searchIcon} />
            <input
              type="search"
              className={styles.searchInput}
              aria-label={uiText('dsh.inspector.filterEventsAria')}
              placeholder={uiText('dsh.inspector.searchPlaceholder')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {(
            [
              ['all', `Todos (${model.stats.totalNodes})`],
              ['hook', `Hooks (${model.stats.hookCount})`],
              ['llm', `Modelo (${model.stats.llmCount})`],
              ['tool', `Tools (${model.stats.toolCount})`],
              ['error', `Erros (${model.stats.errorCount})`],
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
        </div>

        <div className={styles.summaryStats}>
          {model.totalDurationMs > 0 ? <span>{formatDuration(model.totalDurationMs)}</span> : null}
          {model.stats.mutatedHookCount > 0 ? (
            <span className={styles.statMutated}>
              · {model.stats.mutatedHookCount} {uiText('dsh.inspector.mutatedHooks')}
            </span>
          ) : null}
          {model.stats.totalTokens > 0 ? (
            <span>
              · {model.stats.totalTokens.toLocaleString()} {uiText('dsh.inspector.tokensShort')}
            </span>
          ) : null}
          {model.stats.totalCostUsd > 0 ? <span>· ${model.stats.totalCostUsd.toFixed(4)}</span> : null}
          {model.stats.errorCount > 0 ? (
            <span className={styles.statError}>
              · {model.stats.errorCount} {uiText('dsh.inspector.errorsCount')}
            </span>
          ) : null}
        </div>
      </div>

      <div className={styles.split}>
        <div className={styles.railPane}>
          <div className={styles.railHeader}>
            <span>{uiText('dsh.inspector.timelineHeader')}</span>
            <span>{uiText('dsh.inspector.waterfallHeader')}</span>
            <span style={{ textAlign: 'right' }}>{uiText('dsh.inspector.durationShort')}</span>
          </div>
          <div className={styles.railScroll} role="tree" aria-label={uiText('dsh.inspector.timelineAria')}>
            {visibleRows.length === 0 ? (
              <div className={styles.emptyPane}>{uiText('dsh.inspector.noMatchingItems')}</div>
            ) : (
              visibleRows.map(({ node, depth, hasChildren }, index) => {
                const isSelected = selectedNode?.id === node.id;
                const meta = categoryMeta(node);
                const startPct = Math.max(0, Math.min(96, ((node.startMs - model.minStartMs) / totalRange) * 100));
                const widthPct = Math.max(3, Math.min(100 - startPct, (node.durationMs / totalRange) * 100));
                const barClass = [
                  styles.waterfallBar,
                  node.status === 'error' || node.status === 'blocked'
                    ? styles.waterfallBarError
                    : node.kind === 'hook'
                      ? styles.waterfallBarHook
                      : node.kind === 'tool'
                        ? styles.waterfallBarTool
                        : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const isCollapsed = collapsed.has(node.id);

                return (
                  <div
                    key={node.id}
                    role="treeitem"
                    aria-selected={isSelected}
                    tabIndex={0}
                    data-dsh-node={node.kind}
                    className={isSelected ? `${styles.railRow} ${styles.railRowSelected}` : styles.railRow}
                    onClick={() => handleSelectNode(node.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        handleSelectNode(node.id);
                        return;
                      }
                      handleRailKeyDown(event, index);
                    }}
                  >
                    <div className={styles.railLabelCell}>
                      {depth > 0 ? <span aria-hidden="true" style={{ width: `${Math.min(depth, 5) * 14}px`, flexShrink: 0 }} /> : null}
                      {hasChildren ? (
                        <button
                          type="button"
                          className={styles.expandBtn}
                          aria-label={isCollapsed ? 'Expandir filhos' : 'Recolher filhos'}
                          onClick={(event) => {
                            event.stopPropagation();
                            setCollapsed((prev) => {
                              const next = new Set(prev);
                              if (next.has(node.id)) next.delete(node.id);
                              else next.add(node.id);
                              return next;
                            });
                          }}
                        >
                          <Icon name={isCollapsed ? 'ChevR' : 'Chev'} size="sm" />
                        </button>
                      ) : (
                        <span className={styles.expandPlaceholder} aria-hidden="true" />
                      )}
                      <span className={`${styles.catBadge} ${meta.className}`}>{meta.label}</span>
                      <div className={styles.railTextCol}>
                        <div className={styles.railTitleRow}>
                          <span className={node.status === 'error' ? `${styles.railTitle} ${styles.railTitleError}` : styles.railTitle} title={node.title}>
                            {node.title}
                          </span>
                          {node.badgeText ? (
                            <span
                              className={[
                                styles.railPill,
                                node.status === 'mutated' ? styles.railPillMutated : node.status === 'blocked' ? styles.railPillBlocked : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                            >
                              {node.badgeText}
                            </span>
                          ) : null}
                        </div>
                        {node.subtitle ? (
                          <span className={styles.railSub} title={node.subtitle}>
                            {node.subtitle}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className={styles.waterfallTrack} aria-hidden="true">
                      <div className={barClass} style={{ left: `${startPct}%`, width: `${widthPct}%` }} />
                    </div>

                    <span className={styles.durationCell}>{formatDuration(node.durationMs)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className={styles.detailsPane}>
          {selectedNode ? (
            <>
              <div className={styles.detailsHeader}>
                <div className={styles.detailsTitleRow}>
                  <span className={styles.detailsTitle}>{selectedNode.title}</span>
                  <div className={styles.inlineToggleGroup}>
                    {selectedNode.kind === 'llm' && (selectedNode.llm?.exactProviderRequest !== null || selectedNode.llm?.requestJson) ? (
                      <button
                        type="button"
                        data-deep-inspect-trigger="true"
                        className={activeTab === 'deep' ? `${styles.deepInspectBtn} ${styles.deepInspectBtnActive}` : styles.deepInspectBtn}
                        onClick={() => setActiveTab((prev) => (prev === 'deep' ? 'primary' : 'deep'))}
                      >
                        <Icon name="Search" size="sm" />
                        <span>{uiText('dsh.inspector.deepInspect')}</span>
                      </button>
                    ) : null}
                    <span className={`${styles.catBadge} ${categoryMeta(selectedNode).className}`}>{selectedNode.kind.toUpperCase()}</span>
                  </div>
                </div>
                <div className={styles.detailsMeta}>
                  <span>
                    {uiText('dsh.inspector.statusPrefix')} {selectedNode.status}
                  </span>
                  <span>
                    {uiText('dsh.inspector.durationPrefix')} {formatDuration(selectedNode.durationMs)}
                  </span>
                  {selectedNode.startMs > 0 ? (
                    <span>
                      {uiText('dsh.inspector.startPrefix')} {new Date(selectedNode.startMs).toLocaleTimeString()}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className={styles.tabsBar} role="tablist" aria-label={uiText('dsh.inspector.nodeTabsAria')}>
                <div className={styles.tabsLeft}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'primary'}
                    className={activeTab === 'primary' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                    onClick={() => setActiveTab('primary')}
                  >
                    {selectedNode.kind === 'hook' ? 'Antes & Depois (Hook)' : selectedNode.kind === 'llm' ? 'JSON Enviado ao Agente' : 'Input / Output'}
                  </button>
                  {selectedNode.kind === 'llm' ? (
                    <>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'deep'}
                        className={activeTab === 'deep' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                        onClick={() => setActiveTab('deep')}
                      >
                        {uiText('dsh.inspector.deepInspectJsonTab')}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'secondary'}
                        className={activeTab === 'secondary' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                        onClick={() => setActiveTab('secondary')}
                      >
                        {uiText('dsh.inspector.responseAndThinkingTab')}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'metrics'}
                        className={activeTab === 'metrics' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                        onClick={() => setActiveTab('metrics')}
                      >
                        {uiText('dsh.inspector.metricsAndAttributesTab')}
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'raw'}
                    className={activeTab === 'raw' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
                    onClick={() => setActiveTab('raw')}
                  >
                    {uiText('dsh.inspector.rawTab')}
                  </button>
                </div>
              </div>

              <div className={styles.detailsBody}>
                {/* HOOK FORENSIC VIEW */}
                {selectedNode.kind === 'hook' && selectedNode.hook && activeTab === 'primary' ? (
                  <>
                    {selectedNode.hook.error ? <div className={styles.errorBox}>{selectedNode.hook.error}</div> : null}

                    <div>
                      <div className={styles.sectionHeader}>
                        <span className={styles.sectionTitle}>{uiText('dsh.inspector.hookWhatChanged')}</span>
                        <span className={styles.mutationMeta}>
                          {selectedNode.hook.hookRef} · {selectedNode.hook.eventName}
                        </span>
                      </div>
                      {selectedNode.hook.mutations.length === 0 ? (
                        <div className={styles.noticeBanner}>{uiText('dsh.inspector.hookPassthrough')}</div>
                      ) : (
                        selectedNode.hook.mutations.map((mutation, idx) => (
                          <div
                            key={`${mutation.kind}:${idx}`}
                            className={mutation.kind === 'block' ? `${styles.mutationCard} ${styles.mutationCardBlocked}` : styles.mutationCard}
                          >
                            <div className={styles.mutationHeader}>
                              <span>{mutationLabel(mutation)}</span>
                              {typeof mutation.charsAdded === 'number' ? (
                                <span className={styles.mutationMeta}>
                                  +{mutation.charsAdded.toLocaleString()} {uiText('dsh.inspector.charsUnit')}
                                </span>
                              ) : null}
                            </div>
                            {mutation.reason ? <div className={styles.errorBox}>{mutation.reason}</div> : null}
                            {typeof mutation.content === 'string' && mutation.content ? <pre className={styles.preBox}>{mutation.content}</pre> : null}
                            {mutation.before !== undefined || mutation.after !== undefined ? (
                              <div className={styles.diffGrid}>
                                {mutation.before !== undefined ? (
                                  <div className={styles.diffColumn}>
                                    <span className={styles.mutationMeta}>{uiText('memory.learning.before')}</span>
                                    <CodeBlock code={prettyJson(mutation.before)} language="json" />
                                  </div>
                                ) : null}
                                {mutation.after !== undefined ? (
                                  <div className={styles.diffColumn}>
                                    <span className={styles.mutationMeta}>{uiText('memory.learning.after')}</span>
                                    <CodeBlock code={prettyJson(mutation.after)} language="json" />
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        ))
                      )}
                    </div>

                    {selectedNode.hook.before || selectedNode.hook.after ? (
                      <div>
                        <div className={styles.sectionHeader}>
                          <span className={styles.sectionTitle}>{uiText('dsh.inspector.hookStateSnapshotTitle')}</span>
                        </div>
                        <div className={styles.diffGrid}>
                          <div className={styles.diffColumn}>
                            <div className={styles.sectionHeader}>
                              <span className={styles.mutationMeta}>{uiText('dsh.inspector.beforeHook')}</span>
                              {selectedNode.hook.before ? (
                                <button
                                  type="button"
                                  className={styles.actionBtn}
                                  onClick={() => void copyText('hook-before', prettyJson(selectedNode.hook?.before))}
                                >
                                  {copiedTag === 'hook-before' ? 'Copiado' : 'Copiar'}
                                </button>
                              ) : null}
                            </div>
                            <CodeBlock code={prettyJson(selectedNode.hook.before ?? {})} language="json" />
                          </div>
                          <div className={styles.diffColumn}>
                            <div className={styles.sectionHeader}>
                              <span className={styles.mutationMeta}>{uiText('dsh.inspector.afterHook')}</span>
                              {selectedNode.hook.after ? (
                                <button
                                  type="button"
                                  className={styles.actionBtn}
                                  onClick={() => void copyText('hook-after', prettyJson(selectedNode.hook?.after))}
                                >
                                  {copiedTag === 'hook-after' ? 'Copiado' : 'Copiar'}
                                </button>
                              ) : null}
                            </div>
                            <CodeBlock code={prettyJson(selectedNode.hook.after ?? {})} language="json" />
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}

                {/* LLM REQUEST JSON VIEW */}
                {selectedNode.kind === 'llm' && selectedNode.llm && activeTab === 'primary' ? (
                  selectedNode.llm.requestJson ? (
                    <>
                      <div className={styles.sectionHeader}>
                        <span className={styles.sectionTitle}>{uiText('dsh.inspector.payloadSentTitle')}</span>
                        <div className={styles.inlineToggleGroup}>
                          <button
                            type="button"
                            className={llmJsonMode === 'json' ? `${styles.actionBtn} ${styles.actionBtnActive}` : styles.actionBtn}
                            onClick={() => setLlmJsonMode('json')}
                          >
                            {uiText('dsh.inspector.fullJson')}
                          </button>
                          <button
                            type="button"
                            className={llmJsonMode === 'structured' ? `${styles.actionBtn} ${styles.actionBtnActive}` : styles.actionBtn}
                            onClick={() => setLlmJsonMode('structured')}
                          >
                            {uiText('dsh.inspector.structured')}
                          </button>
                          <button
                            type="button"
                            className={styles.actionBtn}
                            onClick={() => void copyText('llm-json', prettyJson(selectedNode.llm?.requestJson))}
                          >
                            {copiedTag === 'llm-json' ? 'Copiado' : 'Copiar JSON'}
                          </button>
                        </div>
                      </div>

                      {llmJsonMode === 'json' ? (
                        <CodeBlock code={prettyJson(selectedNode.llm.requestJson)} language="json" />
                      ) : (
                        <>
                          {selectedNode.llm.promptOriginal || selectedNode.llm.promptEffective ? (
                            <details className={styles.structuredCard} open>
                              <summary>
                                <span>{uiText('dsh.inspector.promptComparison')}</span>
                                <span className={styles.mutationMeta}>
                                  {selectedNode.llm.promptOriginal !== selectedNode.llm.promptEffective ? 'Modificado' : 'Idêntico'}
                                </span>
                              </summary>
                              <div className={styles.structuredCardBody}>
                                <div className={styles.diffGrid}>
                                  <div className={styles.diffColumn}>
                                    <span className={styles.mutationMeta}>{uiText('dsh.inspector.originalPrompt')}</span>
                                    <pre className={styles.preBox}>{selectedNode.llm.promptOriginal ?? '(vazio)'}</pre>
                                  </div>
                                  <div className={styles.diffColumn}>
                                    <span className={styles.mutationMeta}>{uiText('dsh.inspector.effectivePrompt')}</span>
                                    <pre className={styles.preBox}>{selectedNode.llm.promptEffective ?? '(vazio)'}</pre>
                                  </div>
                                </div>
                              </div>
                            </details>
                          ) : null}

                          {selectedNode.llm.systemPrompt ? (
                            <details className={styles.structuredCard} open>
                              <summary>
                                <span>{uiText('dsh.inspector.systemPrompt')}</span>
                                <span className={styles.mutationMeta}>
                                  {selectedNode.llm.systemPrompt.length.toLocaleString()} {uiText('dsh.inspector.charsUnit')}
                                </span>
                              </summary>
                              <div className={styles.structuredCardBody}>
                                <pre className={styles.preBox}>{selectedNode.llm.systemPrompt}</pre>
                              </div>
                            </details>
                          ) : null}

                          {selectedNode.llm.instructionContexts.length > 0 ? (
                            <details className={styles.structuredCard} open>
                              <summary>
                                <span>{uiText('dsh.inspector.injectedContexts')}</span>
                                <span className={styles.mutationMeta}>
                                  {selectedNode.llm.instructionContexts.length} {uiText('dsh.inspector.blocksUnit')}
                                </span>
                              </summary>
                              <div className={styles.structuredCardBody}>
                                <CodeBlock code={prettyJson(selectedNode.llm.instructionContexts)} language="json" />
                              </div>
                            </details>
                          ) : null}

                          <details className={styles.structuredCard} open>
                            <summary>
                              <span>{uiText('dsh.inspector.messagesSent')}</span>
                              <span className={styles.mutationMeta}>
                                {selectedNode.llm.messages.length} {uiText('dsh.inspector.messagesUnit')}
                              </span>
                            </summary>
                            <div className={styles.structuredCardBody}>
                              <CodeBlock code={prettyJson(selectedNode.llm.messages)} language="json" />
                            </div>
                          </details>

                          {selectedNode.llm.tools.length > 0 ? (
                            <details className={styles.structuredCard}>
                              <summary>
                                <span>{uiText('dsh.inspector.declaredTools')}</span>
                                <span className={styles.mutationMeta}>
                                  {selectedNode.llm.tools.length} {uiText('dsh.inspector.toolsUnit')}
                                </span>
                              </summary>
                              <div className={styles.structuredCardBody}>
                                <CodeBlock code={prettyJson(selectedNode.llm.tools)} language="json" />
                              </div>
                            </details>
                          ) : null}

                          {selectedNode.llm.callSettings || selectedNode.llm.providerEnvelope ? (
                            <details className={styles.structuredCard}>
                              <summary>
                                <span>{uiText('dsh.inspector.callSettingsEnvelope')}</span>
                              </summary>
                              <div className={styles.structuredCardBody}>
                                <CodeBlock
                                  code={prettyJson({
                                    callSettings: selectedNode.llm.callSettings,
                                    providerEnvelope: selectedNode.llm.providerEnvelope,
                                  })}
                                  language="json"
                                />
                              </div>
                            </details>
                          ) : null}
                        </>
                      )}
                    </>
                  ) : (
                    <div className={styles.noticeBanner}>{uiText('dsh.inspector.noSnapshotCaptured')}</div>
                  )
                ) : null}

                {/* LLM DEEP INSPECT — EXACT MODEL REQUEST JSON */}
                {selectedNode.kind === 'llm' && selectedNode.llm && activeTab === 'deep'
                  ? (() => {
                      const llm = selectedNode.llm;
                      const steps = llm.providerRequestSteps;
                      const activeStep = steps[selectedRequestStepIndex] ?? steps[0] ?? null;
                      const effectivePayload = activeStep?.body ?? llm.exactProviderRequest ?? llm.requestJson;
                      const captureMeta = captureLevelMeta(activeStep || llm.exactProviderRequest !== null ? 'exact_transport' : llm.transportCaptureLevel);
                      const fullJson = prettyJson(effectivePayload ?? {});
                      const normalizedSearch = deepJsonQuery.trim().toLowerCase();
                      const filteredJson = normalizedSearch
                        ? fullJson
                            .split('\n')
                            .filter((line) => line.toLowerCase().includes(normalizedSearch))
                            .join('\n')
                        : fullJson;
                      const payloadObj =
                        effectivePayload && typeof effectivePayload === 'object' && !Array.isArray(effectivePayload)
                          ? (effectivePayload as Record<string, unknown>)
                          : null;
                      const msgCount = Array.isArray(payloadObj?.messages) ? payloadObj.messages.length : llm.messages.length;
                      const toolCount = Array.isArray(payloadObj?.tools) ? payloadObj.tools.length : llm.tools.length;

                      return (
                        <div className={styles.deepInspectRoot} data-deep-inspect-panel="true">
                          <div className={styles.captureBanner} data-capture-tone={captureMeta.tone}>
                            <div className={styles.captureBannerTop}>
                              <span className={styles.captureBadge} data-capture-tone={captureMeta.tone}>
                                {captureMeta.label}
                              </span>
                              <span className={styles.mutationMeta}>
                                {formatByteSize(fullJson)} · {msgCount} {uiText('dsh.inspector.msgsDotUnit')} {toolCount} {uiText('dsh.inspector.toolsUnit')}
                              </span>
                            </div>
                            <span className={styles.captureDesc}>{captureMeta.description}</span>
                          </div>

                          {steps.length > 1 ? (
                            <div className={styles.stepStrip} role="tablist" aria-label={uiText('dsh.inspector.roundTripsAria')}>
                              {steps.map((step, idx) => (
                                <button
                                  key={step.stepIndex}
                                  type="button"
                                  role="tab"
                                  aria-selected={idx === selectedRequestStepIndex}
                                  className={idx === selectedRequestStepIndex ? `${styles.actionBtn} ${styles.actionBtnActive}` : styles.actionBtn}
                                  onClick={() => setSelectedRequestStepIndex(idx)}
                                >
                                  {uiText('components.step.a15572')} {step.stepIndex + 1}
                                </button>
                              ))}
                            </div>
                          ) : null}

                          <div className={styles.sectionHeader}>
                            <div className={styles.searchWrap}>
                              <Icon name="Search" size="sm" className={styles.searchIcon} />
                              <input
                                type="search"
                                className={styles.searchInput}
                                aria-label={uiText('dsh.inspector.filterJsonLinesAria')}
                                placeholder={uiText('dsh.inspector.filterJsonPlaceholder')}
                                value={deepJsonQuery}
                                onChange={(event) => setDeepJsonQuery(event.target.value)}
                              />
                            </div>
                            <button type="button" className={styles.actionBtn} onClick={() => void copyText('deep-json', fullJson)}>
                              {copiedTag === 'deep-json' ? 'Copiado' : 'Copiar JSON completo'}
                            </button>
                          </div>

                          {effectivePayload ? (
                            <CodeBlock code={filteredJson || '// Nenhuma linha corresponde ao filtro.'} language="json" />
                          ) : (
                            <div className={styles.noticeBanner}>{uiText('dsh.inspector.noPayloadCaptured')}</div>
                          )}
                        </div>
                      );
                    })()
                  : null}

                {/* LLM RESPONSE & THINKING */}
                {selectedNode.kind === 'llm' && selectedNode.llm && activeTab === 'secondary' ? (
                  <>
                    {selectedNode.llm.reasoningText ? (
                      <div>
                        <div className={styles.sectionHeader}>
                          <span className={styles.sectionTitle}>{uiText('dsh.inspector.reasoningThinking')}</span>
                        </div>
                        <pre className={styles.preBox}>{selectedNode.llm.reasoningText}</pre>
                      </div>
                    ) : null}
                    {selectedNode.llm.outputText ? (
                      <div>
                        <div className={styles.sectionHeader}>
                          <span className={styles.sectionTitle}>{uiText('dsh.inspector.generatedResponse')}</span>
                        </div>
                        <pre className={styles.preBox}>{selectedNode.llm.outputText}</pre>
                      </div>
                    ) : null}
                    {!selectedNode.llm.reasoningText && !selectedNode.llm.outputText ? (
                      <div className={styles.noticeBanner}>{uiText('dsh.inspector.noTextOrReasoning')}</div>
                    ) : null}
                  </>
                ) : null}

                {/* LLM METRICS */}
                {selectedNode.kind === 'llm' && selectedNode.llm && activeTab === 'metrics' ? (
                  <table className={styles.kvTable}>
                    <tbody>
                      <tr>
                        <th>{'modelCallId'}</th>
                        <td>{selectedNode.llm.modelCallId}</td>
                      </tr>
                      <tr>
                        <th>{uiText('console.model.b3a01b')}</th>
                        <td>{selectedNode.llm.modelName ?? '—'}</td>
                      </tr>
                      <tr>
                        <th>{uiText('dsh.inspector.transportCapture')}</th>
                        <td>{selectedNode.llm.transportCaptureLevel ?? 'logical_only'}</td>
                      </tr>
                      <tr>
                        <th>{uiText('processing.inputTokens')}</th>
                        <td>{selectedNode.llm.usage?.inputTokens?.toLocaleString() ?? '—'}</td>
                      </tr>
                      <tr>
                        <th>{uiText('processing.outputTokens')}</th>
                        <td>{selectedNode.llm.usage?.outputTokens?.toLocaleString() ?? '—'}</td>
                      </tr>
                      <tr>
                        <th>{uiText('dsh.inspector.cacheRead')}</th>
                        <td>{selectedNode.llm.usage?.cachedInputTokens?.toLocaleString() ?? '—'}</td>
                      </tr>
                      <tr>
                        <th>{uiText('components.total.tokens.466f2e')}</th>
                        <td>{selectedNode.llm.usage?.totalTokens?.toLocaleString() ?? '—'}</td>
                      </tr>
                      <tr>
                        <th>{uiText('dsh.inspector.estimatedCost')}</th>
                        <td>{typeof selectedNode.llm.usage?.costUsd === 'number' ? `$${selectedNode.llm.usage.costUsd.toFixed(5)}` : '—'}</td>
                      </tr>
                    </tbody>
                  </table>
                ) : null}

                {/* TOOL VIEW */}
                {selectedNode.kind === 'tool' && selectedNode.tool && activeTab === 'primary' ? (
                  <>
                    {selectedNode.tool.relatedHookIds.length > 0 ? (
                      <div className={styles.sectionHeader}>
                        <span className={styles.mutationMeta}>{uiText('dsh.inspector.hooksInterceptingTool')}</span>
                        <div className={styles.inlineToggleGroup}>
                          {selectedNode.tool.relatedHookIds.map((hookId, idx) => (
                            <button key={hookId} type="button" className={styles.actionBtn} onClick={() => handleSelectNode(hookId)}>
                              {uiText('dsh.inspector.viewHookPrefix')}
                              {idx + 1}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {selectedNode.tool.error ? <div className={styles.errorBox}>{selectedNode.tool.error}</div> : null}
                    <div>
                      <div className={styles.sectionHeader}>
                        <span className={styles.sectionTitle}>{uiText('dsh.inspector.argumentsInputJson')}</span>
                      </div>
                      <CodeBlock code={prettyJson(selectedNode.tool.input ?? {})} language="json" />
                    </div>
                    {selectedNode.tool.output !== undefined ? (
                      <div>
                        <div className={styles.sectionHeader}>
                          <span className={styles.sectionTitle}>{uiText('dsh.inspector.resultOutput')}</span>
                        </div>
                        <CodeBlock code={prettyJson(selectedNode.tool.output)} language="json" />
                      </div>
                    ) : null}
                  </>
                ) : null}

                {/* STATION / EVENT VIEW */}
                {(selectedNode.kind === 'station' || selectedNode.kind === 'event') && activeTab === 'primary' ? (
                  <>
                    {selectedNode.inputPreview !== undefined ? (
                      <div>
                        <div className={styles.sectionHeader}>
                          <span className={styles.sectionTitle}>{uiText('dsh.inspector.inputPayload')}</span>
                        </div>
                        <CodeBlock code={prettyJson(selectedNode.inputPreview)} language="json" />
                      </div>
                    ) : null}
                    {selectedNode.outputPreview !== undefined ? (
                      <div>
                        <div className={styles.sectionHeader}>
                          <span className={styles.sectionTitle}>{uiText('components.output.70db5e')}</span>
                        </div>
                        <CodeBlock code={prettyJson(selectedNode.outputPreview)} language="json" />
                      </div>
                    ) : null}
                  </>
                ) : null}

                {/* RAW TAB */}
                {activeTab === 'raw' ? (
                  <CodeBlock
                    code={prettyJson(
                      selectedNode.kind === 'hook' && selectedNode.hook?.rawResult !== undefined
                        ? { rawResult: selectedNode.hook.rawResult, events: selectedNode.rawEvents }
                        : selectedNode.rawEvents,
                    )}
                    language="json"
                  />
                ) : null}
              </div>
            </>
          ) : (
            <div className={styles.emptyPane}>{uiText('dsh.inspector.selectItemPrompt')}</div>
          )}
        </div>
      </div>
    </div>
  );
}
