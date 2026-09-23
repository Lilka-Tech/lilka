import { useState } from 'react';
import './decision-graph.css';
import { t as uiText } from '@/client/lilka/i18n';
import type { DecisionGraphEdge, DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';

type Props = { graph: DecisionGraphV1; onChange: (graph: DecisionGraphV1) => void; errors?: string[]; preview?: boolean; availableTools?: string[] };
const question = (node: DecisionGraphNode): node is Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }> =>
  node.kind === 'choice' || node.kind === 'noul' || node.kind === 'score';
const ports = (node: DecisionGraphNode): string[] => {
  if (node.kind === 'choice')
    return [
      ...node.options.map((option) => option.id),
      ...node.sources,
      ...(node.sources.includes('schema_arguments') ? ['selected'] : []),
      'error',
      'abstain',
    ];
  if (node.kind === 'noul') return ['match', 'nonmatch', 'error', 'abstain'];
  if (node.kind === 'score') return [...node.ranges.map((range) => range.id), 'error', 'abstain'];
  if (node.kind === 'tool') return ['success', 'error'];
  return [];
};
const newId = (prefix: string) => `${prefix}.${crypto.randomUUID()}`;
const stepName = (kind: DecisionGraphNode['kind']) =>
  ({
    choice: 'Pergunta de escolha',
    noul: 'Pergunta sim/não',
    score: 'Pergunta de pontuação',
    tool: 'Executar Tool',
    terminal: 'Encerrar',
  })[kind];
const RESULT_NAMES: Record<string, string> = {
  authorized_tools: 'Tool autorizada',
  default_responses: 'Resposta pronta',
  prior_results: 'Resultado anterior',
  schema_arguments: 'Argumentos da Tool',
  selected: 'Selecionado',
  blocked: 'Bloqueado',
  success: 'Sucesso',
  error: 'Erro',
  abstain: 'Sem decisão',
};
const resultName = (result: string) => RESULT_NAMES[result] ?? result;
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [port, setPort] = useState('');
  const [to, setTo] = useState('');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const selected = graph.nodes.find((node) => node.id === selectedId);
  const destinationName = (id: string) => {
    const destination = graph.nodes.find((node) => node.id === id);
    return destination ? stepName(destination.kind) : id;
  };
  const updateNode = (node: DecisionGraphNode) =>
    onChange({ ...graph, revision: graph.revision + 1, nodes: graph.nodes.map((item) => (item.id === node.id ? node : item)) });
  const updateEdge = (edge: DecisionGraphEdge) =>
    onChange({ ...graph, revision: graph.revision + 1, edges: graph.edges.map((item) => (item.id === edge.id ? edge : item)) });
  const addNode = (kind: DecisionGraphNode['kind']) => {
    const node = newNode(kind);
    onChange({ ...graph, revision: graph.revision + 1, entryNodeId: graph.entryNodeId ?? node.id, nodes: [...graph.nodes, node] });
    setSelectedId(node.id);
  };
  const removeNode = (id: string) => {
    onChange({
      ...graph,
      revision: graph.revision + 1,
      entryNodeId: graph.entryNodeId === id ? null : graph.entryNodeId,
      nodes: graph.nodes.filter((node) => node.id !== id),
      edges: graph.edges.filter((edge) => edge.from !== id && edge.to !== id),
    });
    setSelectedId(null);
  };
  const source = graph.nodes.find((node) => node.id === from);
  const connectTo = (targetId: string) => {
    if (!source || !port || !ports(source).includes(port)) return;
    const edgeId = newId('edge');
    onChange({
      ...graph,
      revision: graph.revision + 1,
      edges: [...graph.edges, { id: edgeId, from, port, to: targetId, priority: graph.edges.length, enabled: true }],
    });
    setSelectedEdgeId(edgeId);
    setFrom('');
    setPort('');
    setTo('');
  };
  const connect = () => {
    if (!to || !graph.nodes.some((node) => node.id === to)) return;
    connectTo(to);
  };
  return (
    <section className="lk-decision-graph" aria-label={uiText('decisionFlow.diagram')}>
      <header>
        <h3>Etapas do fluxo</h3>
        <p>Selecione uma etapa para editar seus detalhes abaixo do mapa. Para criar um caminho, escolha um resultado e depois clique na etapa de destino.</p>
      </header>
      {!preview && (
        <div role="toolbar" aria-label={uiText('decisionFlow.addStep')}>
          {(['choice', 'noul', 'score', 'tool', 'terminal'] as const).map((kind) => (
            <button key={kind} type="button" onClick={() => addNode(kind)}>
              Adicionar {stepName(kind)}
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
      <div role="group" aria-label={uiText('decisionFlow.diagramCanvas')} className="lk-decision-graph-canvas">
        {graph.nodes.map((node, index) => (
          <div key={node.id} className="lk-decision-graph-node">
            <button
              type="button"
              aria-label={uiText('decisionFlow.nodeLabel', { kind: node.kind, id: node.id })}
              aria-invalid={errors.some((error) => error.startsWith(`nodes.${index}.`)) || undefined}
              aria-current={selectedId === node.id ? 'step' : undefined}
              data-entry={graph.entryNodeId === node.id || undefined}
              onClick={() => {
                if (preview) return;
                if (from && port) connectTo(node.id);
                else setSelectedId(node.id);
              }}
              className="lk-decision-graph-node__main"
            >
              <strong>
                {graph.entryNodeId === node.id ? 'Início · ' : ''}
                {stepName(node.kind)}
              </strong>
              <span>{question(node) ? node.prompt : node.kind === 'tool' ? node.toolId : node.result}</span>
            </button>
            {!preview && (
              <div className="lk-decision-graph-node__ports">
                {ports(node).map((result) => (
                  <button
                    key={result}
                    type="button"
                    aria-label={uiText('decisionFlow.connectPort', { id: node.id, port: result })}
                    aria-pressed={from === node.id && port === result}
                    onClick={() => {
                      setFrom(node.id);
                      setPort(result);
                    }}
                  >
                    {resultName(result)} →
                  </button>
                ))}
              </div>
            )}
            <div className="lk-decision-graph-node__routes">
              {graph.edges
                .filter((edge) => edge.from === node.id)
                .map((edge) => (
                  <button
                    key={edge.id}
                    type="button"
                    aria-label={uiText('decisionFlow.routeLabel', { id: edge.id })}
                    aria-pressed={selectedEdgeId === edge.id}
                    onClick={() => setSelectedEdgeId(edge.id)}
                    disabled={preview}
                  >
                    <span>
                      {resultName(edge.port)} → {destinationName(edge.to)}
                    </span>
                    <small>Prioridade {edge.priority}</small>
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>
      {!preview && (
        <div role="group" aria-label={uiText('decisionFlow.selectedConnection')} style={{ display: 'grid', gap: 6 }}>
          {graph.edges
            .map((edge, index) => ({ edge, index }))
            .filter(({ edge }) => edge.id === selectedEdgeId)
            .map(({ edge, index }) => (
              <div
                key={edge.id}
                aria-invalid={errors.some((error) => error.startsWith(`edges.${index}.`)) || undefined}
                style={{ border: errors.some((error) => error.startsWith(`edges.${index}.`)) ? '2px solid var(--lk-err)' : undefined }}
              >
                <span>
                  {edge.from} / {edge.port} → {edge.to}
                </span>
                <label>
                  {uiText('decisionFlow.target')}{' '}
                  <select
                    aria-label={uiText('decisionFlow.targetEdge', { id: edge.id })}
                    value={edge.to}
                    onChange={(event) => updateEdge({ ...edge, to: event.currentTarget.value })}
                  >
                    {graph.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {' '}
                  {uiText('decisionFlow.priority')}{' '}
                  <input
                    aria-label={uiText('decisionFlow.priorityEdge', { id: edge.id })}
                    type="number"
                    min={0}
                    max={1000}
                    value={edge.priority}
                    onInput={(event) => updateEdge({ ...edge, priority: Number(event.currentTarget.value) })}
                  />
                </label>
                <label>
                  {' '}
                  {uiText('decisionFlow.enabled')}{' '}
                  <input
                    aria-label={uiText('decisionFlow.enabledEdge', { id: edge.id })}
                    type="checkbox"
                    checked={edge.enabled}
                    onChange={(event) => updateEdge({ ...edge, enabled: event.target.checked })}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => onChange({ ...graph, revision: graph.revision + 1, edges: graph.edges.filter((item) => item.id !== edge.id) })}
                >
                  {uiText('decisionFlow.deleteConnection')}
                </button>
              </div>
            ))}
        </div>
      )}
      {!preview && (
        <details className="lk-decision-graph__manual">
          <summary>Conectar etapas por formulário</summary>
          <p>Use esta opção quando preferir escolher origem, resultado e destino nos campos.</p>
          <fieldset>
            <legend>{uiText('decisionFlow.connectSteps')}</legend>
            <label>
              {uiText('decisionFlow.from')}{' '}
              <select
                aria-label={uiText('decisionFlow.connectionSource')}
                value={from}
                onChange={(event) => {
                  setFrom(event.currentTarget.value);
                  setPort('');
                }}
              >
                <option value="">{uiText('decisionFlow.selectSource')}</option>
                {graph.nodes
                  .filter((node) => ports(node).length)
                  .map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.id}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {' '}
              {uiText('decisionFlow.result')}{' '}
              <select aria-label={uiText('decisionFlow.connectionResult')} value={port} onChange={(event) => setPort(event.currentTarget.value)}>
                <option value="">{uiText('decisionFlow.selectResult')}</option>
                {source &&
                  ports(source).map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {' '}
              {uiText('decisionFlow.to')}{' '}
              <select aria-label={uiText('decisionFlow.connectionTarget')} value={to} onChange={(event) => setTo(event.currentTarget.value)}>
                <option value="">{uiText('decisionFlow.selectTarget')}</option>
                {graph.nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.id}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={connect} disabled={!from || !port || !to}>
              {uiText('decisionFlow.connect')}
            </button>
          </fieldset>
        </details>
      )}
      {!preview && selected && (
        <NodeInspector
          selected={selected}
          availableTools={availableTools}
          updateNode={updateNode}
          setEntry={() => onChange({ ...graph, revision: graph.revision + 1, entryNodeId: selected.id })}
          removeNode={() => removeNode(selected.id)}
        />
      )}
    </section>
  );
}

function NodeInspector({
  selected,
  availableTools,
  updateNode,
  setEntry,
  removeNode,
}: {
  selected: DecisionGraphNode;
  availableTools?: string[];
  updateNode: (node: DecisionGraphNode) => void;
  setEntry: () => void;
  removeNode: () => void;
}) {
  return (
    <fieldset aria-label={uiText('decisionFlow.stepProperties')}>
      <legend>{uiText('decisionFlow.kindProperties', { kind: selected.kind })}</legend>
      <label>
        {' '}
        {uiText('decisionFlow.id')} <input value={selected.id} readOnly />
      </label>
      {question(selected) && (
        <>
          <label>
            {' '}
            {uiText('decisionFlow.prompt')}{' '}
            <textarea
              aria-label={uiText('decisionFlow.questionPrompt')}
              value={selected.prompt}
              onInput={(event) => updateNode({ ...selected, prompt: event.currentTarget.value })}
            />
          </label>
          <label>
            {' '}
            {uiText('decisionFlow.order')}{' '}
            <input
              aria-label={uiText('decisionFlow.questionOrder')}
              type="number"
              min={0}
              max={1000}
              value={selected.order}
              onInput={(event) => updateNode({ ...selected, order: Number(event.currentTarget.value) })}
            />
          </label>
          <label>
            {' '}
            {uiText('decisionFlow.enabled')}{' '}
            <input
              aria-label={uiText('decisionFlow.questionEnabled')}
              type="checkbox"
              checked={selected.enabled}
              onChange={(event) => updateNode({ ...selected, enabled: event.target.checked })}
            />
          </label>
        </>
      )}
      <NodeKindFields selected={selected} updateNode={updateNode} availableTools={availableTools} />
      <button type="button" onClick={setEntry}>
        {uiText('decisionFlow.setEntry')}
      </button>
      <button type="button" onClick={removeNode}>
        {uiText('decisionFlow.deleteStep')}
      </button>
    </fieldset>
  );
}

function NodeKindFields({
  selected,
  updateNode,
  availableTools,
}: {
  selected: DecisionGraphNode;
  updateNode: (node: DecisionGraphNode) => void;
  availableTools?: string[];
}) {
  return (
    <>
      {selected.kind === 'noul' && (
        <label>
          {' '}
          {uiText('decisionFlow.trueThreshold')}{' '}
          <input
            aria-label={uiText('decisionFlow.trueThreshold')}
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={selected.threshold}
            onInput={(event) => updateNode({ ...selected, threshold: Number(event.currentTarget.value) })}
          />
        </label>
      )}
      {selected.kind === 'choice' && (
        <>
          <label>
            {' '}
            {uiText('decisionFlow.choiceOptionsHelp')}
            <textarea
              aria-label={uiText('decisionFlow.choiceOptions')}
              value={selected.options.map((option) => `${option.id}: ${option.description}`).join('\n')}
              onInput={(event) =>
                updateNode({
                  ...selected,
                  options: event.currentTarget.value
                    .split('\n')
                    .filter(Boolean)
                    .map((line) => {
                      const [id, ...description] = line.split(':');
                      return { id: id.trim(), description: description.join(':').trim() };
                    }),
                })
              }
            />
          </label>
          <fieldset>
            <legend>{uiText('decisionFlow.dynamicOptions')}</legend>
            {(['authorized_tools', 'default_responses', 'prior_results', 'schema_arguments'] as const).map((value) => (
              <label key={value}>
                <input
                  type="checkbox"
                  aria-label={uiText('decisionFlow.sourceKind', { kind: value })}
                  checked={selected.sources.includes(value)}
                  onChange={(event) =>
                    updateNode({
                      ...selected,
                      sources: event.target.checked ? [...selected.sources, value] : selected.sources.filter((item) => item !== value),
                    })
                  }
                />
                {value}
              </label>
            ))}
          </fieldset>
        </>
      )}
      {selected.kind === 'score' && (
        <>
          <label>
            {' '}
            {uiText('decisionFlow.scoreLegendHelp')}
            <textarea
              aria-label={uiText('decisionFlow.scoreLegend')}
              value={selected.legend.map((item) => `${item.id}: ${item.label}: ${item.value}`).join('\n')}
              onInput={(event) =>
                updateNode({
                  ...selected,
                  legend: event.currentTarget.value
                    .split('\n')
                    .filter(Boolean)
                    .map((line) => {
                      const [id, label, value] = line.split(':');
                      return { id: id.trim(), label: label.trim(), value: Number(value) };
                    }),
                })
              }
            />
          </label>
          <label>
            {' '}
            {uiText('decisionFlow.scoreRangesHelp')}
            <textarea
              aria-label={uiText('decisionFlow.scoreRanges')}
              value={selected.ranges.map((item) => `${item.id}: ${item.minimum}: ${item.maximum}`).join('\n')}
              onInput={(event) =>
                updateNode({
                  ...selected,
                  ranges: event.currentTarget.value
                    .split('\n')
                    .filter(Boolean)
                    .map((line) => {
                      const [id, minimum, maximum] = line.split(':');
                      return { id: id.trim(), minimum: Number(minimum), maximum: Number(maximum) };
                    }),
                })
              }
            />
          </label>
        </>
      )}
      {selected.kind === 'tool' && <ToolFields selected={selected} updateNode={updateNode} availableTools={availableTools} />}
      {selected.kind === 'terminal' && (
        <>
          <label>
            {' '}
            {uiText('decisionFlow.result')}{' '}
            <select
              aria-label={uiText('decisionFlow.terminalResult')}
              value={selected.result}
              onInput={(event) => updateNode({ ...selected, result: event.currentTarget.value as 'completed' | 'blocked' })}
            >
              <option value="completed">{uiText('decisionFlow.completed')}</option>
              <option value="blocked">{uiText('decisionFlow.blocked')}</option>
            </select>
          </label>
          <label>
            {uiText('decisionFlow.reason')}{' '}
            <textarea
              aria-label={uiText('decisionFlow.terminalReason')}
              value={selected.reason ?? ''}
              onInput={(event) => updateNode({ ...selected, reason: event.currentTarget.value })}
            />
          </label>
        </>
      )}
    </>
  );
}

function ToolFields({
  selected,
  updateNode,
  availableTools,
}: {
  selected: Extract<DecisionGraphNode, { kind: 'tool' }>;
  updateNode: (node: DecisionGraphNode) => void;
  availableTools?: string[];
}) {
  return (
    <>
      <label>
        {uiText('decisionFlow.toolId')}{' '}
        <input
          aria-label={uiText('decisionFlow.toolId')}
          list="decision-available-tools"
          value={selected.toolId}
          onInput={(event) => updateNode({ ...selected, toolId: event.currentTarget.value })}
        />
      </label>
      <datalist id="decision-available-tools">
        {availableTools?.map((tool) => (
          <option key={tool} value={tool} />
        ))}
      </datalist>
      {selected.selectedCandidate ? (
        <p>{uiText('decisionFlow.selectedToolHelp')}</p>
      ) : availableTools && !availableTools.includes(selected.toolId) ? (
        <p role="alert">{uiText('decisionFlow.unavailableTool', { id: selected.toolId })}</p>
      ) : null}
      <label>
        {uiText('decisionFlow.argumentSource')}{' '}
        <select
          aria-label={uiText('decisionFlow.toolArgumentSource')}
          value={selected.argumentSource}
          onChange={(event) =>
            updateNode({ ...selected, argumentSource: event.currentTarget.value as Extract<DecisionGraphNode, { kind: 'tool' }>['argumentSource'] })
          }
        >
          {(['fixed', 'schema_choice', 'user_input', 'prior_result'] as const).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {selected.argumentSource === 'fixed' && (
        <label>
          {uiText('decisionFlow.argumentsJson')}{' '}
          <textarea
            aria-label={uiText('decisionFlow.toolArguments')}
            defaultValue={JSON.stringify(selected.arguments ?? {}, null, 2)}
            onInput={(event) => {
              try {
                updateNode({ ...selected, arguments: JSON.parse(event.currentTarget.value) as Record<string, unknown> });
              } catch {
                /* Keep incomplete JSON in the field until valid. */
              }
            }}
          />
        </label>
      )}
    </>
  );
}
