import { type ComponentProps, useEffect, useState } from 'react';
import { AgentRuntimeMatrix } from '@/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix';
import './decision-graph.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { DecisionGraphEditor } from './DecisionGraphEditor';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
};
type RuntimeModel = {
  id: string;
  name: string;
  interactionKind?: 'choice' | 'generative';
  outputModalities?: string[] | null;
  provider?: { name?: string | null } | null;
};

function currentModelId(agent: AgentResponse): string {
  return String(agent.executionSequence?.find((entry) => entry.type === 'model')?.id ?? agent.model?.id ?? '');
}

async function persistSelectedModel(input: {
  agentId: string;
  modelId: string;
  choice: boolean;
  graph: DecisionGraphV1 | null;
  mutate: (value: never) => Promise<unknown>;
}) {
  const nextGraph = input.choice && !input.graph ? createSystemOneGraphPreset() : input.graph;
  await input.mutate({
    id: input.agentId,
    modelId: input.modelId,
    executionSequence: [{ type: 'model', id: input.modelId }],
    ...(input.choice && nextGraph ? { decisionGraph: nextGraph } : {}),
  } as never);
  return input.choice ? nextGraph : null;
}

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery({ agentId: agent.id, projectId }, { enabled: Boolean(agent.id && projectId) });
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const models = ((modelsQuery.data ?? []) as RuntimeModel[]).filter(
    (model) =>
      model.interactionKind === 'choice' ||
      !model.outputModalities?.length ||
      model.outputModalities.some((output) => ['text', 'decision:choice', 'decision:score', 'decision:noul'].includes(output)),
  );
  const utils = trpc.useUtils();
  const [modelId, setModelId] = useState<string>(currentModelId(agent));
  const [graph, setGraph] = useState<DecisionGraphV1 | null>(agent.decisionGraph ?? null);
  const [savedRevision, setSavedRevision] = useState(agent.decisionGraph?.revision ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  const selectedModel = models.find((model) => model.id === modelId);
  const systemOne = selectedModel?.interactionKind === 'choice' || (!selectedModel && agent.model?.id === modelId && agent.model?.interactionKind === 'choice');
  const decisionModels = models.filter((model) => model.interactionKind === 'choice');
  // biome-ignore lint/correctness/useExhaustiveDependencies: Agent identity owns the editable runtime draft; query refetch must not erase unsaved graph changes.
  useEffect(() => {
    setModelId(currentModelId(agent));
    setGraph(agent.decisionGraph ?? null);
    setSavedRevision(agent.decisionGraph?.revision ?? null);
  }, [agent.id]);
  const saveModel = async (nextModelId: string) => {
    if (!nextModelId) return;
    const previousModelId = modelId;
    setModelId(nextModelId);
    try {
      const nextGraph = await persistSelectedModel({
        agentId: agent.id,
        modelId: nextModelId,
        choice: models.find((model) => model.id === nextModelId)?.interactionKind === 'choice',
        graph,
        mutate: save.mutateAsync,
      });
      if (nextGraph) {
        setGraph(nextGraph);
        setSavedRevision(nextGraph.revision);
      }
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setModelId(previousModelId);
      setErrors([error instanceof Error ? error.message : 'Could not save model']);
    }
  };
  const saveGraph = async () => {
    if (!graph) return;
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
      return;
    }
    try {
      const saved = await save.mutateAsync({ id: agent.id, decisionGraph: parsed.data });
      setSavedRevision(saved.decisionGraph?.revision ?? null);
      setGraph(saved.decisionGraph ?? null);
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'Could not save decision flow']);
    }
  };
  return (
    <div className="lk-agent-runtime">
      <header>
        <h2>Configuração da engine do Agent</h2>
        <p>O modelo executa este Agent. Para System 1, o fluxo e os limites abaixo pertencem ao Agent e acompanham sua configuração compartilhada.</p>
      </header>
      <RuntimeModelSelector models={models} modelId={modelId} busy={save.isPending} onSelect={saveModel} />
      <RuntimeModelNotice selectedModel={selectedModel} systemOne={systemOne} decisionModels={decisionModels} />
      <RuntimeGraphPanel
        visible={systemOne}
        graph={graph}
        savedRevision={savedRevision}
        errors={errors}
        busy={save.isPending}
        allowedTools={runtime.data?.operations.flatMap((operation) => operation.capabilityScope.allowed)}
        onChange={(next) => {
          setGraph(next);
          setErrors([]);
        }}
        onCreate={() => setGraph(createSystemOneGraphPreset())}
        onSave={saveGraph}
      />
      {errors.length && !systemOne ? <p role="alert">{errors.join('; ')}</p> : null}
      <RuntimeTechnicalInspection visible={systemOne} data={runtime.data ?? null} />
    </div>
  );
}

function RuntimeModelNotice({
  selectedModel,
  systemOne,
  decisionModels,
}: {
  selectedModel?: RuntimeModel;
  systemOne: boolean;
  decisionModels: RuntimeModel[];
}) {
  if (!selectedModel || systemOne) return null;
  return (
    <section className="lk-agent-runtime__notice" aria-label="Tipo da engine selecionada">
      <strong>Esta engine gera texto; não executa o fluxo de decisões System 1.</strong>
      <p>
        {selectedModel.name} ({selectedModel.provider?.name ?? 'provedor não informado'}) está cadastrada como modelo generativo. Para editar perguntas,
        chamadas de Tool e repetição do loop, escolha uma engine de decisão no seletor acima
        {decisionModels.length ? `, como ${decisionModels.map((model) => model.name).join(' ou ')}` : ''}.
      </p>
    </section>
  );
}

type RuntimeInspectionData = ComponentProps<typeof AgentRuntimeMatrix>;
function RuntimeTechnicalInspection({ visible, data }: { visible: boolean; data: RuntimeInspectionData | null }) {
  if (!visible || !data) return null;
  return (
    <details className="lk-agent-runtime__technical">
      <summary>Inspeção técnica da execução</summary>
      <p>Plano efetivo e diagnóstico calculados pelo runtime. A edição do loop acontece no fluxo acima; Tools autorizadas são configuradas em Capacidades.</p>
      <AgentRuntimeMatrix {...data} />
    </details>
  );
}

function RuntimeModelSelector({
  models,
  modelId,
  busy,
  onSelect,
}: {
  models: RuntimeModel[];
  modelId: string;
  busy: boolean;
  onSelect: (id: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const visibleModels = models.filter(
    (model) =>
      models.length <= 20 ||
      model.id === modelId ||
      model.interactionKind === 'choice' ||
      (search.trim() && `${model.name} ${model.provider?.name ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())),
  );
  return (
    <section className="lk-runtime-model" aria-label="Engine do Agent">
      <span className="lk-agent-runtime__eyebrow">1 · Engine</span>
      <h2>Quem executa este Agent?</h2>
      <p>Escolha uma engine. Modelos de decisão controlam o loop abaixo; modelos generativos produzem texto. Outros Agents entram como Tools em Capacidades.</p>
      <label htmlFor="agent-runtime-model-search">Buscar modelo generativo</label>
      <input
        id="agent-runtime-model-search"
        type="search"
        value={search}
        placeholder="Nome do modelo ou provedor"
        onChange={(event) => setSearch(event.currentTarget.value)}
      />
      <label htmlFor="agent-runtime-model">Modelo e provedor</label>
      <select id="agent-runtime-model" aria-label="Modelo de execução" value={modelId} disabled={busy} onChange={(event) => void onSelect(event.target.value)}>
        <option value="" disabled={Boolean(modelId)}>
          Selecione um modelo
        </option>
        {visibleModels.map((model) => (
          <option key={model.id} value={model.id}>
            {model.name}
            {model.provider?.name ? ` (${model.provider.name})` : ''}
            {model.interactionKind === 'choice' ? ' · decisão System 1' : ' · generativo'}
          </option>
        ))}
      </select>
    </section>
  );
}

function RuntimeGraphPanel({
  visible,
  graph,
  savedRevision,
  errors,
  busy,
  allowedTools,
  onChange,
  onCreate,
  onSave,
}: {
  visible: boolean;
  graph: DecisionGraphV1 | null;
  savedRevision: number | null;
  errors: string[];
  busy: boolean;
  allowedTools?: string[];
  onChange: (graph: DecisionGraphV1) => void;
  onCreate: () => void;
  onSave: () => Promise<void>;
}) {
  if (!visible) return null;
  if (!graph)
    return (
      <section className="lk-agent-runtime__flow">
        <span className="lk-agent-runtime__eyebrow">2 · Fluxo de decisão</span>
        <h2>Defina como a engine decide</h2>
        <p>Comece com um fluxo pronto: decidir a próxima ação, preparar argumentos, executar uma Tool e avaliar o resultado. Depois ajuste cada etapa.</p>
        <button type="button" onClick={onCreate}>
          Criar fluxo de decisão
        </button>
      </section>
    );
  return (
    <section className="lk-agent-runtime__flow">
      <span className="lk-agent-runtime__eyebrow">2 · Fluxo de decisão</span>
      <h2>Como a engine decide e repete o loop</h2>
      {savedRevision === 0 ? <p>Fluxo padrão aplicado ao criar este Agent. Ajuste as etapas e salve para criar uma nova revisão.</p> : null}
      <ol className="lk-agent-runtime__loop">
        <li>
          <strong>Decidir</strong>
          <span>A pergunta inicial escolhe uma Tool, uma resposta pronta ou uma saída.</span>
        </li>
        <li>
          <strong>Executar</strong>
          <span>Se escolher uma Tool, o fluxo prepara os argumentos e a chama.</span>
        </li>
        <li>
          <strong>Continuar ou encerrar</strong>
          <span>O resultado volta à pergunta inicial, ou uma etapa terminal encerra a execução.</span>
        </li>
      </ol>
      <fieldset className="lk-agent-runtime__limits" aria-label="Limites do loop">
        <legend>Limites do loop</legend>
        <label>
          Máximo de etapas por execução
          <input
            aria-label="Máximo de etapas por execução"
            type="number"
            min={1}
            max={256}
            value={graph.maxSteps}
            onInput={(event) => onChange({ ...graph, revision: graph.revision + 1, maxSteps: Number(event.currentTarget.value) })}
          />
        </label>
        <label>
          Máximo de chamadas à engine
          <input
            aria-label="Máximo de chamadas à engine"
            type="number"
            min={1}
            max={256}
            value={graph.maxProviderCalls}
            onInput={(event) => onChange({ ...graph, revision: graph.revision + 1, maxProviderCalls: Number(event.currentTarget.value) })}
          />
        </label>
      </fieldset>
      <DecisionGraphEditor graph={graph} availableTools={allowedTools} onChange={onChange} errors={errors} />
      <p className="lk-agent-runtime__revision">
        {uiText('decisionFlow.savedRevision', { revision: savedRevision ?? uiText('decisionFlow.none') })}
        {graph.revision !== savedRevision ? uiText('decisionFlow.unsavedChanges') : ''}
      </p>
      <button type="button" onClick={() => void onSave()} disabled={busy || graph.revision === savedRevision}>
        {uiText('decisionFlow.save')}
      </button>
    </section>
  );
}
