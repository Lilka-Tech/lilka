import { useEffect, useState } from 'react';
import './decision-graph.css';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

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
type AcpBackend = { id: string; name: string; command: string };

function currentModelId(agent: AgentResponse): string {
  return String(agent.executionSequence?.find((entry) => entry.type === 'model')?.id ?? agent.model?.id ?? '');
}
function currentAcpId(agent: AgentResponse): string {
  return String(agent.executionSequence?.find((entry) => entry.type === 'acp')?.id ?? agent.acpProvider?.id ?? '');
}

async function persistSelectedModel(input: {
  agentId: string;
  modelId: string;
  choice: boolean;
  engineId?: string | null;
  mutate: (value: never) => Promise<unknown>;
}) {
  await input.mutate({
    id: input.agentId,
    modelId: input.modelId,
    executionSequence: [{ type: 'model', id: input.modelId }],
    decisionEngineId: input.choice ? input.engineId || null : null,
  } as never);
}

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery({ agentId: agent.id, projectId }, { enabled: Boolean(agent.id && projectId) });
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const acpQuery = trpc.acpRouter?.queryAcpProviders?.useQuery?.();
  const acpProviders = (acpQuery?.data ?? []) as AcpBackend[];
  const enginesQuery = trpc.decisionEngineRouter.list.useQuery({ projectId });
  const models = (modelsQuery.data ?? []) as RuntimeModel[];
  const utils = trpc.useUtils();
  const [modelId, setModelId] = useState<string>(currentModelId(agent));
  const [acpId, setAcpId] = useState<string>(currentAcpId(agent));
  const [engineId, setEngineId] = useState<string>(agent.decisionEngineId ?? '');
  const [backendKind, setBackendKind] = useState<'model' | 'acp'>(currentAcpId(agent) ? 'acp' : 'model');
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  const selectedModel = models.find((model) => model.id === modelId);
  const systemOne = selectedModel?.interactionKind === 'choice' || (!selectedModel && agent.model?.id === modelId && agent.model?.interactionKind === 'choice');
  const decisionModels = models.filter((model) => model.interactionKind === 'choice');
  // biome-ignore lint/correctness/useExhaustiveDependencies: Agent identity changes reset this selection; background refetch must not interrupt it.
  useEffect(() => {
    setModelId(currentModelId(agent));
    setAcpId(currentAcpId(agent));
    setEngineId(agent.decisionEngineId ?? '');
    setBackendKind(currentAcpId(agent) ? 'acp' : 'model');
  }, [agent.id]);
  const saveModel = async (nextModelId: string) => {
    if (!nextModelId) return;
    const previousModelId = modelId;
    setModelId(nextModelId);
    try {
      const choice = models.find((model) => model.id === nextModelId)?.interactionKind === 'choice';
      const availableEngines = choice && !enginesQuery.data ? (await enginesQuery.refetch()).data : enginesQuery.data;
      const nextEngineId = choice ? engineId || availableEngines?.find((engine) => engine.isDefault)?.id : null;
      if (choice && !nextEngineId) throw new Error('A engine padrão ainda não está disponível. Tente novamente.');
      await persistSelectedModel({
        agentId: agent.id,
        modelId: nextModelId,
        choice,
        engineId: nextEngineId,
        mutate: save.mutateAsync,
      });
      setErrors([]);
      setAcpId('');
      setEngineId(nextEngineId || '');
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setModelId(previousModelId);
      setErrors([error instanceof Error ? error.message : 'Could not save model']);
    }
  };
  const saveAcp = async (nextAcpId: string) => {
    if (!nextAcpId) return;
    const previousAcpId = acpId;
    setAcpId(nextAcpId);
    try {
      await save.mutateAsync({
        id: agent.id,
        executionSequence: [{ type: 'acp', id: nextAcpId }],
        decisionEngineId: null,
      });
      setModelId('');
      setEngineId('');
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setAcpId(previousAcpId);
      setErrors([error instanceof Error ? error.message : 'Não foi possível salvar o ACP']);
    }
  };
  const saveEngine = async (nextEngineId: string) => {
    if (!nextEngineId) return;
    try {
      await save.mutateAsync({ id: agent.id, decisionEngineId: nextEngineId });
      setEngineId(nextEngineId);
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'Não foi possível associar a engine']);
    }
  };
  return (
    <div className="lk-agent-runtime">
      <header>
        <h2>Execução do Agent</h2>
        <p>Escolha um modelo ou um provedor ACP. O Agent usa somente o backend selecionado.</p>
      </header>
      <RuntimeModelSelector
        models={models}
        acpProviders={acpProviders}
        modelId={modelId}
        acpId={acpId}
        backendKind={backendKind}
        onBackendKindChange={setBackendKind}
        busy={save.isPending}
        loading={modelsQuery.isLoading}
        onSelectModel={saveModel}
        onSelectAcp={saveAcp}
      />
      {backendKind === 'model' ? <RuntimeModelNotice selectedModel={selectedModel} systemOne={systemOne} decisionModels={decisionModels} /> : null}
      {backendKind === 'model' && systemOne ? (
        <section className="lk-agent-runtime__flow">
          <h2>Engine de decisão</h2>
          <p>
            Este modelo escolhe entre as Tools autorizadas e as respostas prontas do Agent. Após cada Tool, a engine decide se continua ou encerra. Ela não
            escreve uma resposta livre.
          </p>
          <label htmlFor="agent-decision-engine">Engine System 1</label>
          <select
            id="agent-decision-engine"
            aria-label="Engine System 1"
            value={engineId}
            disabled={save.isPending}
            onChange={(event) => void saveEngine(event.target.value)}
          >
            <option value="">Selecione uma engine</option>
            {(enginesQuery.data ?? []).map((engine) => (
              <option key={engine.id} value={engine.id}>
                {engine.name}
                {engine.isDefault ? ' · padrão' : ''}
              </option>
            ))}
          </select>
          {engineId ? (
            <p>Fluxo aplicado: {enginesQuery.data?.find((engine) => engine.id === engineId)?.description ?? 'Engine selecionada'}.</p>
          ) : (
            <p>Selecione uma engine para definir como o Agent escolhe, usa Tools e encerra.</p>
          )}
          <a href={`/projects/${projectId}/harness/workshop/engines`}>Gerenciar engines no Workshop</a>
        </section>
      ) : null}
      {errors.length ? <p role="alert">{errors.join('; ')}</p> : null}
      {backendKind === 'model' && systemOne && runtime.data ? (
        <p className="lk-agent-runtime__status">
          Configuração efetiva carregada. Tools são autorizadas em Capacidades; as decisões de cada conversa aparecem na execução.
        </p>
      ) : null}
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
      <strong>Este cadastro não oferece decisões tipadas.</strong>
      <p>
        {selectedModel.name} via {selectedModel.provider?.name ?? 'provedor não informado'} não expõe a interface tipada de decisão. O nome Jev, quando
        disponível via OpenCode, não muda a capacidade desse cadastro.
        {decisionModels.length ? ` Para usar o loop de decisão, selecione ${decisionModels.map((model) => model.name).join(' ou ')}.` : ''}
      </p>
    </section>
  );
}

function RuntimeModelSelector({
  models,
  acpProviders,
  modelId,
  acpId,
  backendKind,
  onBackendKindChange,
  busy,
  loading,
  onSelectModel,
  onSelectAcp,
}: {
  models: RuntimeModel[];
  acpProviders: AcpBackend[];
  modelId: string;
  acpId: string;
  backendKind: 'model' | 'acp';
  onBackendKindChange: (kind: 'model' | 'acp') => void;
  busy: boolean;
  loading: boolean;
  onSelectModel: (id: string) => Promise<void>;
  onSelectAcp: (id: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const visibleModels = models.filter(
    (model) => !search.trim() || `${model.name} ${model.provider?.name ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()) || model.id === modelId,
  );
  return (
    <section className="lk-runtime-model" aria-label="Engine do Agent">
      <h2>Quem executa este Agent?</h2>
      <label htmlFor="agent-runtime-backend">Tipo de execução</label>
      <select
        id="agent-runtime-backend"
        aria-label="Tipo de execução"
        value={backendKind}
        disabled={busy}
        onChange={(event) => onBackendKindChange(event.target.value as 'model' | 'acp')}
      >
        <option value="model">Modelo</option>
        <option value="acp" disabled={!acpProviders.length}>
          ACP{acpProviders.length ? '' : ' (nenhum provedor configurado)'}
        </option>
      </select>
      {backendKind === 'acp' ? (
        <>
          <label htmlFor="agent-runtime-acp">Provedor ACP</label>
          <select id="agent-runtime-acp" aria-label="Provedor ACP" value={acpId} disabled={busy} onChange={(event) => void onSelectAcp(event.target.value)}>
            <option value="" disabled>
              Selecione um provedor ACP
            </option>
            {acpProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
          <p>O modelo interno e as opções da sessão ACP são escolhidos na conversa.</p>
        </>
      ) : null}
      {backendKind !== 'acp' ? (
        <>
          <label htmlFor="agent-runtime-model-search">Buscar modelo</label>
          <input
            id="agent-runtime-model-search"
            type="search"
            value={search}
            placeholder={loading ? 'Carregando modelos…' : `Nome do modelo ou provedor · ${models.length} disponíveis`}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          <label htmlFor="agent-runtime-model">Modelo e provedor</label>
          <select
            id="agent-runtime-model"
            aria-label="Modelo de execução"
            value={modelId}
            disabled={busy}
            onChange={(event) => void onSelectModel(event.target.value)}
          >
            <option value="" disabled>
              {loading ? 'Carregando modelos…' : 'Selecione um modelo'}
            </option>
            {visibleModels.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
                {model.provider?.name ? ` (${model.provider.name})` : ''}
                {model.interactionKind === 'choice' ? ' · decisão System 1' : ' · texto'}
              </option>
            ))}
          </select>
          {search && !visibleModels.length ? <p>Nenhum modelo encontrado.</p> : null}
        </>
      ) : null}
    </section>
  );
}
