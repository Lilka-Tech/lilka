import { useId, useState } from 'react';
import './decision-graph.css';
import { t as uiText } from '@/client/lilka/i18n';
import type { DecisionGraphEdge, DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { DecisionGraphFlow, type FlowKindLabels } from './DecisionGraphFlow';

type Props = { graph: DecisionGraphV1; onChange: (graph: DecisionGraphV1) => void; errors?: string[]; preview?: boolean; availableTools?: string[] };

type QuestionNode = Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>;
type ChoiceNode = Extract<DecisionGraphNode, { kind: 'choice' }>;
type ScoreNode = Extract<DecisionGraphNode, { kind: 'score' }>;
type ToolNode = Extract<DecisionGraphNode, { kind: 'tool' }>;

const isQuestion = (node: DecisionGraphNode): node is QuestionNode => node.kind === 'choice' || node.kind === 'noul' || node.kind === 'score';

const newId = (prefix: string) => `${prefix}.${crypto.randomUUID()}`;

const KIND_BADGE: Record<DecisionGraphNode['kind'], string> = {
  choice: uiText('decisionFlow.kindBadgeChoice'),
  noul: uiText('decisionFlow.kindBadgeBool'),
  score: uiText('decisionFlow.kindBadgeScore'),
  tool: uiText('decisionFlow.kindBadgeTool'),
  terminal: uiText('decisionFlow.kindBadgeTerminal'),
};
const KIND_HELP: Record<DecisionGraphNode['kind'], string> = {
  choice: uiText('decisionFlow.kindHelpChoice'),
  noul: uiText('decisionFlow.kindHelpBool'),
  score: uiText('decisionFlow.kindHelpScore'),
  tool: uiText('decisionFlow.kindHelpTool'),
  terminal: uiText('decisionFlow.kindHelpTerminal'),
};
// A switch avoids linting object literals keyed by the runtime snake_case port ids.
function label(value: string): string {
  switch (value) {
    case 'authorized_tools':
      return uiText('decisionFlow.sourceAuthorizedTools');
    case 'default_responses':
      return uiText('decisionFlow.sourceDefaultResponses');
    case 'prior_results':
      return uiText('decisionFlow.sourcePriorResults');
    case 'schema_arguments':
      return uiText('decisionFlow.sourceSchemaArguments');
    case 'selected':
      return uiText('decisionFlow.sourceSelected');
    case 'success':
      return uiText('decisionFlow.sourceSuccess');
    case 'error':
      return uiText('decisionFlow.sourceError');
    case 'abstain':
      return uiText('decisionFlow.sourceAbstain');
    default:
      return value;
  }
}

/**
 * An answer a node can produce, plus the "meaning" hint. This is the single model
 * the UI renders: input question → each possible answer → a destination edge.
 * `port` matches the runtime routing port; the UI reads/writes edges by (from, port).
 */
type AnswerVariation = { port: string; label: string; detail?: string; tag?: string };

function answerVariations(node: DecisionGraphNode): AnswerVariation[] {
  if (node.kind === 'noul')
    return [
      { port: 'match', label: uiText('decisionFlow.answerYes'), detail: uiText('decisionFlow.answerConfidenceAtLeast', { threshold: node.threshold }) },
      { port: 'nonmatch', label: uiText('decisionFlow.answerNo'), detail: uiText('decisionFlow.answerConfidenceBelow', { threshold: node.threshold }) },
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  if (node.kind === 'score')
    return [
      ...node.ranges.map((range) => ({ port: range.id, label: range.id, detail: `${range.minimum} … ${range.maximum}` })),
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  if (node.kind === 'choice')
    return [
      ...node.options.map((option) => ({ port: option.id, label: option.id, detail: option.description })),
      ...node.sources.map((source) => ({
        port: source,
        label: label(source),
        detail: uiText('decisionFlow.answerDynamic'),
        tag: uiText('decisionFlow.answerDynamic'),
      })),
      ...(node.sources.includes('schema_arguments')
        ? [{ port: 'selected', label: label('selected'), detail: uiText('decisionFlow.answerChosenArguments') }]
        : []),
      { port: 'error', label: label('error') },
      { port: 'abstain', label: label('abstain') },
    ];
  if (node.kind === 'tool')
    return [
      { port: 'success', label: label('success') },
      { port: 'error', label: label('error') },
    ];
  return [];
}

const newNode = (kind: DecisionGraphNode['kind']): DecisionGraphNode => {
  const id = newId(kind);
  if (kind === 'choice') return { id, kind, prompt: 'Which option?', enabled: true, order: 0, options: [{ id: 'option', description: 'Option' }], sources: [] };
  if (kind === 'noul') return { id, kind, prompt: 'Is this true?', enabled: true, order: 0, threshold: 0.8 };
  if (kind === 'score')
    return {
      id,
      kind,
      prompt: 'How strong is this signal?',
      enabled: true,
      order: 0,
      legend: [
        { id: 'low', label: 'Low', value: 0 },
        { id: 'high', label: 'High', value: 1 },
      ],
      ranges: [
        { id: 'low', minimum: 0, maximum: 0.5 },
        { id: 'high', minimum: 0.500001, maximum: 1 },
      ],
    };
  if (kind === 'tool') return { id, kind, toolId: 'tool.id', argumentSource: 'fixed', arguments: {} };
  return { id, kind, result: 'completed' };
};

export function DecisionGraphEditor({ graph, onChange, errors = [], preview = false, availableTools }: Props) {
  const destinationName = (id: string) => {
    const destination = graph.nodes.find((node) => node.id === id);
    return destination ? `${KIND_BADGE[destination.kind]} · ${destination.id}` : id;
  };
  const bump = (patch: Partial<DecisionGraphV1>) => onChange({ ...graph, revision: graph.revision + 1, ...patch });
  const updateNode = (node: DecisionGraphNode) => bump({ nodes: graph.nodes.map((item) => (item.id === node.id ? node : item)) });
  const removeNode = (id: string) =>
    bump({
      entryNodeId: graph.entryNodeId === id ? null : graph.entryNodeId,
      nodes: graph.nodes.filter((node) => node.id !== id),
      edges: graph.edges.filter((edge) => edge.from !== id && edge.to !== id),
    });

  // Route a specific answer (from, port) to a destination node — the single edit
  // that couples an answer to the next action. Empty target removes the route.
  const routeAnswer = (from: string, port: string, to: string) => {
    const existing = graph.edges.filter((edge) => edge.from === from && edge.port === port);
    if (!to) {
      bump({ edges: graph.edges.filter((edge) => !(edge.from === from && edge.port === port)) });
      return;
    }
    if (existing.length) {
      bump({ edges: graph.edges.map((edge) => (edge.from === from && edge.port === port ? { ...edge, to } : edge)) });
      return;
    }
    bump({
      edges: [...graph.edges, { id: newId('edge'), from, port, to, priority: graph.edges.length, enabled: true }],
    });
  };
  const setRouteEnabled = (from: string, port: string, enabled: boolean) =>
    bump({ edges: graph.edges.map((edge) => (edge.from === from && edge.port === port ? { ...edge, enabled } : edge)) });

  const nodeHasError = (id: string) => {
    const index = graph.nodes.findIndex((node) => node.id === id);
    return index >= 0 && errors.some((error) => error.startsWith(`nodes.${index}.`));
  };

  const invalidNodeIds = new Set(graph.nodes.filter((node) => nodeHasError(node.id)).map((node) => node.id));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedNode = selectedId ? (graph.nodes.find((node) => node.id === selectedId) ?? null) : null;
  const kindLabels: FlowKindLabels = KIND_BADGE;

  // In preview mode there is no add/delete; the flow is read-only but still
  // navigable, and selecting a node reveals its (read-only) details below.
  return (
    <section className="lk-decision-graph" aria-label={uiText('decisionFlow.diagram')}>
      <header>
        <h3>{uiText('decisionFlow.stepsHeading')}</h3>
        <p>{uiText('decisionFlow.stepsHelp')}</p>
      </header>
      {!preview && (
        <div role="toolbar" aria-label={uiText('decisionFlow.addStep')}>
          {(['choice', 'noul', 'score'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                const node = newNode(kind);
                bump({ entryNodeId: graph.entryNodeId ?? node.id, nodes: [...graph.nodes, node] });
                setSelectedId(node.id);
              }}
            >
              {uiText('decisionFlow.addKind', { kind: KIND_BADGE[kind] })}
            </button>
          ))}
          <span className="lk-decision-graph__toolbar-sep" aria-hidden="true" />
          {(['tool', 'terminal'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                const node = newNode(kind);
                bump({ entryNodeId: graph.entryNodeId ?? node.id, nodes: [...graph.nodes, node] });
                setSelectedId(node.id);
              }}
            >
              {uiText('decisionFlow.addKind', { kind: KIND_BADGE[kind] })}
            </button>
          ))}
        </div>
      )}
      {errors.length > 0 && (
        <div role="alert">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
      {graph.nodes.length === 0 ? (
        <p className="lk-decision-graph__empty">{uiText('decisionFlow.stepsHelp')}</p>
      ) : (
        <DecisionGraphFlow
          graph={graph}
          kindLabels={kindLabels}
          answerLabel={label}
          selectedNodeId={selectedId}
          onSelectNode={setSelectedId}
          invalidNodeIds={invalidNodeIds}
        />
      )}
      {preview ? (
        <div className="lk-decision-graph__readonly-cards">
          {graph.nodes.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              isEntry={graph.entryNodeId === node.id}
              hasError={nodeHasError(node.id)}
              preview
              nodes={graph.nodes}
              edges={graph.edges}
              availableTools={availableTools}
              destinationName={destinationName}
              onUpdate={updateNode}
              onRemove={() => undefined}
              onSetEntry={() => undefined}
              onRoute={routeAnswer}
              onToggleRoute={setRouteEnabled}
            />
          ))}
        </div>
      ) : selectedNode ? (
        <NodeCard
          node={selectedNode}
          isEntry={graph.entryNodeId === selectedNode.id}
          hasError={nodeHasError(selectedNode.id)}
          preview={preview}
          nodes={graph.nodes}
          edges={graph.edges}
          availableTools={availableTools}
          destinationName={destinationName}
          onUpdate={updateNode}
          onRemove={() => {
            removeNode(selectedNode.id);
            setSelectedId(null);
          }}
          onSetEntry={() => bump({ entryNodeId: selectedNode.id })}
          onRoute={routeAnswer}
          onToggleRoute={setRouteEnabled}
        />
      ) : (
        <p className="lk-decision-graph__hint">{uiText('decisionFlow.selectNodeHint')}</p>
      )}
    </section>
  );
}

function NodeCard({
  node,
  isEntry,
  hasError,
  preview,
  nodes,
  edges,
  availableTools,
  destinationName,
  onUpdate,
  onRemove,
  onSetEntry,
  onRoute,
  onToggleRoute,
}: {
  node: DecisionGraphNode;
  isEntry: boolean;
  hasError: boolean;
  preview: boolean;
  nodes: DecisionGraphNode[];
  edges: DecisionGraphEdge[];
  availableTools?: string[];
  destinationName: (id: string) => string;
  onUpdate: (node: DecisionGraphNode) => void;
  onRemove: () => void;
  onSetEntry: () => void;
  onRoute: (from: string, port: string, to: string) => void;
  onToggleRoute: (from: string, port: string, enabled: boolean) => void;
}) {
  const variations = answerVariations(node);
  return (
    <article
      className="lk-decision-card"
      data-entry={isEntry || undefined}
      data-kind={node.kind}
      aria-invalid={hasError || undefined}
      aria-label={uiText('decisionFlow.nodeLabel', { kind: node.kind, id: node.id })}
    >
      <header className="lk-decision-card__head">
        <div className="lk-decision-card__badges">
          {isEntry ? <span className="lk-decision-card__entry">{uiText('decisionFlow.entryBadge')}</span> : null}
          <span className="lk-decision-card__kind" data-kind={node.kind}>
            {KIND_BADGE[node.kind]}
          </span>
          <code className="lk-decision-card__id">{node.id}</code>
        </div>
        {!preview ? (
          <div className="lk-decision-card__head-actions">
            {!isEntry ? (
              <button type="button" onClick={onSetEntry} title={uiText('decisionFlow.makeEntry')}>
                {uiText('decisionFlow.setEntry')}
              </button>
            ) : null}
            <button type="button" className="lk-decision-card__delete" onClick={onRemove}>
              {uiText('decisionFlow.deleteStep')}
            </button>
          </div>
        ) : null}
      </header>

      <p className="lk-decision-card__help">{KIND_HELP[node.kind]}</p>

      {isQuestion(node) ? (
        <QuestionBody node={node} preview={preview} availableTools={availableTools} onUpdate={onUpdate} />
      ) : node.kind === 'tool' ? (
        <ToolBody node={node} preview={preview} availableTools={availableTools} onUpdate={onUpdate} />
      ) : (
        <TerminalBody node={node} preview={preview} onUpdate={onUpdate} />
      )}

      {variations.length > 0 ? (
        <AnswerRoutes
          node={node}
          variations={variations}
          preview={preview}
          nodes={nodes}
          edges={edges}
          destinationName={destinationName}
          onRoute={onRoute}
          onToggleRoute={onToggleRoute}
        />
      ) : null}
    </article>
  );
}

/**
 * The core coupling widget: for each possible answer of this node, show
 * "answer → then go to [destination]". Editable inline; preview shows the route
 * as read-only text. This is what removes the "decoupled" feel — every answer
 * visibly leads somewhere.
 */
function AnswerRoutes({
  node,
  variations,
  preview,
  nodes,
  edges,
  destinationName,
  onRoute,
  onToggleRoute,
}: {
  node: DecisionGraphNode;
  variations: AnswerVariation[];
  preview: boolean;
  nodes: DecisionGraphNode[];
  edges: DecisionGraphEdge[];
  destinationName: (id: string) => string;
  onRoute: (from: string, port: string, to: string) => void;
  onToggleRoute: (from: string, port: string, enabled: boolean) => void;
}) {
  const routeFor = (port: string) => edges.find((edge) => edge.from === node.id && edge.port === port);
  return (
    <div className="lk-decision-card__answers">
      <h4>{uiText('decisionFlow.answersHeading')}</h4>
      <dl className="lk-decision-card__answer-list" aria-label={uiText('decisionFlow.variationsLabel', { id: node.id })}>
        {variations.map((variation) => {
          const route = routeFor(variation.port);
          const connected = Boolean(route);
          return (
            <div
              key={variation.port}
              className="lk-decision-card__answer"
              data-connected={connected || undefined}
              data-disabled={route && !route.enabled ? true : undefined}
            >
              <dt>
                <span className="lk-decision-card__answer-label">{variation.label}</span>
                {variation.tag ? <span className="lk-decision-card__answer-tag">{variation.tag}</span> : null}
                {variation.detail ? <small>{variation.detail}</small> : null}
              </dt>
              <dd>
                <span className="lk-decision-card__arrow" aria-hidden="true">
                  {uiText('decisionFlow.answerThenGoTo')} →
                </span>
                {preview ? (
                  <span className="lk-decision-card__answer-dest">
                    {route
                      ? `${destinationName(route.to)}${route.enabled ? '' : uiText('decisionFlow.disabledSuffix')}`
                      : uiText('decisionFlow.answerNoDestination')}
                  </span>
                ) : (
                  <span className="lk-decision-card__answer-controls">
                    <select
                      aria-label={uiText('decisionFlow.answerDestinationLabel', { answer: variation.label, id: node.id })}
                      value={route?.to ?? ''}
                      onChange={(event) => onRoute(node.id, variation.port, event.currentTarget.value)}
                    >
                      <option value="">{uiText('decisionFlow.answerNoDestination')}</option>
                      {nodes
                        .filter((candidate) => candidate.id !== node.id)
                        .map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {destinationName(candidate.id)}
                          </option>
                        ))}
                    </select>
                    {route ? (
                      <label className="lk-decision-card__answer-enabled">
                        <input
                          type="checkbox"
                          aria-label={uiText('decisionFlow.answerDisableLabel', { answer: variation.label, id: node.id })}
                          checked={route.enabled}
                          onChange={(event) => onToggleRoute(node.id, variation.port, event.target.checked)}
                        />
                        {uiText('decisionFlow.enabled')}
                      </label>
                    ) : null}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function QuestionBody({
  node,
  preview,
  availableTools,
  onUpdate,
}: {
  node: QuestionNode;
  preview: boolean;
  availableTools?: string[];
  onUpdate: (node: DecisionGraphNode) => void;
}) {
  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__prompt">{node.prompt}</p>
        {node.kind === 'noul' ? (
          <p className="lk-decision-card__meta">
            {uiText('decisionFlow.trueThreshold')}: {node.threshold}
          </p>
        ) : null}
        {node.kind === 'choice' ? (
          <ul className="lk-decision-card__meta-list">
            {node.options.map((option) => (
              <li key={option.id}>
                <code>{option.id}</code> — {option.description}
              </li>
            ))}
            {node.sources.length ? (
              <li className="lk-decision-card__meta-sources">
                {uiText('decisionFlow.dynamicOptions')}: {node.sources.map(label).join(', ')}
              </li>
            ) : null}
          </ul>
        ) : null}
        {node.kind === 'score' ? (
          <ul className="lk-decision-card__meta-list">
            {node.legend.map((item) => (
              <li key={item.id}>
                <code>{item.id}</code> — {item.label} = {item.value}
              </li>
            ))}
            {node.ranges.map((range) => (
              <li key={`range.${range.id}`}>
                <code>{range.id}</code>: {range.minimum} … {range.maximum}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    );
  }
  return (
    <div className="lk-decision-card__body">
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.questionText')}
        <textarea
          aria-label={uiText('decisionFlow.questionPrompt')}
          value={node.prompt}
          rows={2}
          onInput={(event) => onUpdate({ ...node, prompt: event.currentTarget.value })}
        />
      </label>
      <div className="lk-decision-card__row">
        <label className="lk-decision-card__inline-field">
          {uiText('decisionFlow.order')}
          <input
            aria-label={uiText('decisionFlow.questionOrder')}
            type="number"
            min={0}
            max={1000}
            value={node.order}
            onInput={(event) => onUpdate({ ...node, order: Number(event.currentTarget.value) })}
          />
        </label>
        <label className="lk-decision-card__checkbox">
          <input
            type="checkbox"
            aria-label={uiText('decisionFlow.questionEnabled')}
            checked={node.enabled}
            onChange={(event) => onUpdate({ ...node, enabled: event.target.checked })}
          />
          {uiText('decisionFlow.enabled')}
        </label>
      </div>
      {node.kind === 'noul' ? <NoulFields node={node} onUpdate={onUpdate} /> : null}
      {node.kind === 'choice' ? <ChoiceFields node={node} onUpdate={onUpdate} availableTools={availableTools} /> : null}
      {node.kind === 'score' ? <ScoreFields node={node} onUpdate={onUpdate} /> : null}
    </div>
  );
}

function NoulFields({ node, onUpdate }: { node: Extract<DecisionGraphNode, { kind: 'noul' }>; onUpdate: (node: DecisionGraphNode) => void }) {
  return (
    <label className="lk-decision-card__inline-field">
      {uiText('decisionFlow.trueThreshold')}
      <input
        aria-label={uiText('decisionFlow.trueThreshold')}
        type="number"
        min={0}
        max={1}
        step={0.01}
        value={node.threshold}
        onInput={(event) => onUpdate({ ...node, threshold: Number(event.currentTarget.value) })}
      />
    </label>
  );
}

function ChoiceFields({ node, onUpdate, availableTools }: { node: ChoiceNode; onUpdate: (node: DecisionGraphNode) => void; availableTools?: string[] }) {
  const setOptions = (options: ChoiceNode['options']) => onUpdate({ ...node, options });
  const updateOption = (index: number, patch: Partial<ChoiceNode['options'][number]>) =>
    setOptions(node.options.map((option, current) => (current === index ? { ...option, ...patch } : option)));
  return (
    <fieldset className="lk-decision-card__group">
      <legend>{uiText('decisionFlow.choiceOptions')}</legend>
      {/* Hidden structured mirror kept for automation/round-trip parity with the answer list. */}
      <textarea
        className="lk-sr-only"
        tabIndex={-1}
        aria-label={uiText('decisionFlow.choiceOptions')}
        value={node.options.map((option) => `${option.id}: ${option.description}`).join('\n')}
        onInput={(event) =>
          setOptions(
            event.currentTarget.value
              .split('\n')
              .filter(Boolean)
              .map((line) => {
                const [id, ...description] = line.split(':');
                return { id: id.trim(), description: description.join(':').trim() };
              }),
          )
        }
      />
      <div className="lk-decision-card__options">
        {node.options.map((option, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited (may be empty/duplicate transiently).
          <div key={`${option.id}.${index}`} className="lk-decision-card__option-row">
            <input
              aria-label={uiText('decisionFlow.choiceOptionId')}
              value={option.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) => updateOption(index, { id: event.currentTarget.value.trim() })}
            />
            <input
              aria-label={uiText('decisionFlow.choiceOptionDescription')}
              value={option.description}
              placeholder={uiText('decisionFlow.placeholderDescription')}
              onInput={(event) => updateOption(index, { description: event.currentTarget.value })}
            />
            <button
              type="button"
              aria-label={uiText('decisionFlow.removeChoiceOption', { id: option.id })}
              onClick={() => setOptions(node.options.filter((_, current) => current !== index))}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="lk-decision-card__add-row"
          onClick={() => setOptions([...node.options, { id: `option${node.options.length + 1}`, description: '' }])}
        >
          {uiText('decisionFlow.addChoiceOption')}
        </button>
      </div>
      <div className="lk-decision-card__catalogs">
        <span className="lk-decision-card__catalogs-help">{uiText('decisionFlow.dynamicCatalogsHelp')}</span>
        {(['authorized_tools', 'default_responses', 'prior_results', 'schema_arguments'] as const).map((source) => (
          <label key={source} className="lk-decision-card__checkbox">
            <input
              type="checkbox"
              aria-label={uiText('decisionFlow.sourceKind', { kind: source })}
              checked={node.sources.includes(source)}
              onChange={(event) =>
                onUpdate({
                  ...node,
                  sources: event.target.checked ? [...node.sources, source] : node.sources.filter((item) => item !== source),
                })
              }
            />
            {label(source)}
          </label>
        ))}
      </div>
      {availableTools && node.sources.includes('authorized_tools') && availableTools.length === 0 ? (
        <p role="note" className="lk-decision-card__meta">
          {uiText('decisionFlow.dynamicOptions')}
        </p>
      ) : null}
    </fieldset>
  );
}

function ScoreFields({ node, onUpdate }: { node: ScoreNode; onUpdate: (node: DecisionGraphNode) => void }) {
  const setRanges = (ranges: ScoreNode['ranges']) => onUpdate({ ...node, ranges });
  const updateRange = (index: number, patch: Partial<ScoreNode['ranges'][number]>) =>
    setRanges(node.ranges.map((range, current) => (current === index ? { ...range, ...patch } : range)));
  return (
    <fieldset className="lk-decision-card__group">
      <legend>{uiText('decisionFlow.scoreRanges')}</legend>
      {/* Hidden structured mirror kept for automation/round-trip parity. */}
      <textarea
        className="lk-sr-only"
        tabIndex={-1}
        aria-label={uiText('decisionFlow.scoreRanges')}
        value={node.ranges.map((range) => `${range.id}: ${range.minimum}: ${range.maximum}`).join('\n')}
        onInput={(event) =>
          setRanges(
            event.currentTarget.value
              .split('\n')
              .filter(Boolean)
              .map((line) => {
                const [id, minimum, maximum] = line.split(':');
                return { id: id.trim(), minimum: Number(minimum), maximum: Number(maximum) };
              }),
          )
        }
      />
      <textarea
        className="lk-sr-only"
        tabIndex={-1}
        aria-label={uiText('decisionFlow.scoreLegend')}
        value={node.legend.map((item) => `${item.id}: ${item.label}: ${item.value}`).join('\n')}
        onInput={(event) =>
          onUpdate({
            ...node,
            legend: event.currentTarget.value
              .split('\n')
              .filter(Boolean)
              .map((line) => {
                const [id, legendLabel, value] = line.split(':');
                return { id: id.trim(), label: legendLabel.trim(), value: Number(value) };
              }),
          })
        }
      />
      <div className="lk-decision-card__ranges">
        {node.ranges.map((range, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional while ids are being edited (may be empty/duplicate transiently).
          <div key={`${range.id}.${index}`} className="lk-decision-card__range-row">
            <input
              aria-label={uiText('decisionFlow.scoreRangeId')}
              value={range.id}
              placeholder={uiText('decisionFlow.placeholderId')}
              onInput={(event) => updateRange(index, { id: event.currentTarget.value.trim() })}
            />
            <input
              aria-label={uiText('decisionFlow.scoreRangeMin')}
              type="number"
              step={0.01}
              value={range.minimum}
              onInput={(event) => updateRange(index, { minimum: Number(event.currentTarget.value) })}
            />
            <input
              aria-label={uiText('decisionFlow.scoreRangeMax')}
              type="number"
              step={0.01}
              value={range.maximum}
              onInput={(event) => updateRange(index, { maximum: Number(event.currentTarget.value) })}
            />
            <button
              type="button"
              aria-label={uiText('decisionFlow.removeScoreRange', { id: range.id })}
              onClick={() => setRanges(node.ranges.filter((_, current) => current !== index))}
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="lk-decision-card__add-row"
          onClick={() => setRanges([...node.ranges, { id: `range${node.ranges.length + 1}`, minimum: 0, maximum: 1 }])}
        >
          {uiText('decisionFlow.addScoreRange')}
        </button>
      </div>
    </fieldset>
  );
}

function ToolBody({
  node,
  preview,
  availableTools,
  onUpdate,
}: {
  node: ToolNode;
  preview: boolean;
  availableTools?: string[];
  onUpdate: (node: DecisionGraphNode) => void;
}) {
  const listId = useId();
  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__meta">
          {uiText('decisionFlow.toolId')}: <code>{node.toolId}</code> · {uiText('decisionFlow.argumentSource')}: {node.argumentSource}
          {node.selectedCandidate ? ` · ${uiText('decisionFlow.selectedToolHelp')}` : ''}
        </p>
      </section>
    );
  }
  return (
    <div className="lk-decision-card__body">
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.toolId')}
        <input
          aria-label={uiText('decisionFlow.toolId')}
          list={listId}
          value={node.toolId}
          onInput={(event) => onUpdate({ ...node, toolId: event.currentTarget.value })}
        />
      </label>
      <datalist id={listId}>
        {availableTools?.map((tool) => (
          <option key={tool} value={tool} />
        ))}
      </datalist>
      {node.selectedCandidate ? (
        <p className="lk-decision-card__meta">{uiText('decisionFlow.selectedToolHelp')}</p>
      ) : availableTools && !availableTools.includes(node.toolId) ? (
        <p role="alert">{uiText('decisionFlow.unavailableTool', { id: node.toolId })}</p>
      ) : null}
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.argumentSource')}
        <select
          aria-label={uiText('decisionFlow.toolArgumentSource')}
          value={node.argumentSource}
          onChange={(event) => onUpdate({ ...node, argumentSource: event.currentTarget.value as ToolNode['argumentSource'] })}
        >
          {(['fixed', 'schema_choice', 'user_input', 'prior_result'] as const).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {node.argumentSource === 'fixed' ? (
        <label className="lk-decision-card__field">
          {uiText('decisionFlow.argumentsJson')}
          <textarea
            aria-label={uiText('decisionFlow.toolArguments')}
            defaultValue={JSON.stringify(node.arguments ?? {}, null, 2)}
            onInput={(event) => {
              try {
                onUpdate({ ...node, arguments: JSON.parse(event.currentTarget.value) as Record<string, unknown> });
              } catch {
                /* Keep incomplete JSON in the field until valid. */
              }
            }}
          />
        </label>
      ) : null}
    </div>
  );
}

function TerminalBody({
  node,
  preview,
  onUpdate,
}: {
  node: Extract<DecisionGraphNode, { kind: 'terminal' }>;
  preview: boolean;
  onUpdate: (node: DecisionGraphNode) => void;
}) {
  if (preview) {
    return (
      <section className="lk-decision-card__body" aria-label={uiText('decisionFlow.readOnlyDetails')}>
        <p className="lk-decision-card__meta">
          {uiText('decisionFlow.result')}: {node.result === 'completed' ? uiText('decisionFlow.completed') : uiText('decisionFlow.blocked')}
          {node.reason ? ` · ${node.reason}` : ''}
        </p>
      </section>
    );
  }
  return (
    <div className="lk-decision-card__body">
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.result')}
        <select
          aria-label={uiText('decisionFlow.terminalResult')}
          value={node.result}
          onChange={(event) => onUpdate({ ...node, result: event.currentTarget.value as 'completed' | 'blocked' })}
        >
          <option value="completed">{uiText('decisionFlow.completed')}</option>
          <option value="blocked">{uiText('decisionFlow.blocked')}</option>
        </select>
      </label>
      <label className="lk-decision-card__field">
        {uiText('decisionFlow.reason')}
        <textarea
          aria-label={uiText('decisionFlow.terminalReason')}
          value={node.reason ?? ''}
          rows={2}
          onInput={(event) => onUpdate({ ...node, reason: event.currentTarget.value })}
        />
      </label>
    </div>
  );
}
