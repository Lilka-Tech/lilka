import { useEffect, useState } from 'react';
import { AgentRuntimeMatrix } from '@/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix';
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
    <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 920, margin: '0 auto', width: '100%', boxSizing: 'border-box', display: 'grid', gap: 16 }}>
      <RuntimeModelSelector models={models} modelId={modelId} busy={save.isPending} onSelect={saveModel} />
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
      {systemOne && runtime.data ? (
        <AgentRuntimeMatrix
          operations={runtime.data.operations}
          effectivePolicyHash={runtime.data.effectivePolicyHash}
          decisionGraph={runtime.data.decisionGraph}
        />
      ) : null}
    </div>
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
  return (
    <section className="lk-runtime-model" aria-label="Engine do Agent">
      <h2>Modelo de execução</h2>
      <p>Escolha o modelo que executa este Agent. As Tools autorizadas são configuradas em Capacidades.</p>
      <label htmlFor="agent-runtime-model">LLM</label>
      <select id="agent-runtime-model" aria-label="Modelo de execução" value={modelId} disabled={busy} onChange={(event) => void onSelect(event.target.value)}>
        <option value="" disabled={Boolean(modelId)}>
          Selecione um modelo
        </option>
        {models.map((model) => (
          <option key={model.id} value={model.id}>
            {model.name}
            {model.provider?.name ? ` (${model.provider.name})` : ''}
            {model.interactionKind === 'choice' ? ' · System 1' : ''}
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
      <button type="button" onClick={onCreate}>
        Criar fluxo de decisão
      </button>
    );
  return (
    <section>
      <DecisionGraphEditor graph={graph} availableTools={allowedTools} onChange={onChange} errors={errors} />
      <p>
        {uiText('decisionFlow.savedRevision', { revision: savedRevision ?? uiText('decisionFlow.none') })}
        {graph.revision !== savedRevision ? uiText('decisionFlow.unsavedChanges') : ''}
      </p>
      <button type="button" onClick={() => void onSave()} disabled={busy || graph.revision === savedRevision}>
        {uiText('decisionFlow.save')}
      </button>
    </section>
  );
}
