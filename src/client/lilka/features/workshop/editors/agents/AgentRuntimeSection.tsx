import { useEffect, useState } from 'react';
import './decision-graph.css';
import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
};
type RuntimeModel = {
  id: string;
  name: string;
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

async function persistSelectedModel(input: { agentId: string; modelId: string; mutate: (value: never) => Promise<unknown> }) {
  await input.mutate({
    id: input.agentId,
    modelId: input.modelId,
    executionSequence: [{ type: 'model', id: input.modelId }],
  } as never);
}

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery({ agentId: agent.id, projectId }, { enabled: Boolean(agent.id && projectId) });
  const modelsQuery = trpc.modelRouter.queryModels.useQuery();
  const acpQuery = trpc.acpRouter?.queryAcpProviders?.useQuery?.();
  const acpProviders = (acpQuery?.data ?? []) as AcpBackend[];
  const models = (modelsQuery.data ?? []) as RuntimeModel[];
  const utils = trpc.useUtils();
  const [modelId, setModelId] = useState<string>(currentModelId(agent));
  const [acpId, setAcpId] = useState<string>(currentAcpId(agent));
  const [backendKind, setBackendKind] = useState<'model' | 'acp'>(currentAcpId(agent) ? 'acp' : 'model');
  const [errors, setErrors] = useState<string[]>([]);
  const save = trpc.agentRouter.updateAgent.useMutation();
  const selectedModel = models.find((model) => model.id === modelId);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Agent identity changes reset this selection; background refetch must not interrupt it.
  useEffect(() => {
    setModelId(currentModelId(agent));
    setAcpId(currentAcpId(agent));
    setBackendKind(currentAcpId(agent) ? 'acp' : 'model');
  }, [agent.id]);
  const saveModel = async (nextModelId: string) => {
    if (!nextModelId) return;
    const previousModelId = modelId;
    setModelId(nextModelId);
    try {
      await persistSelectedModel({ agentId: agent.id, modelId: nextModelId, mutate: save.mutateAsync });
      setErrors([]);
      setAcpId('');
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
      });
      setModelId('');
      setErrors([]);
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      await runtime.refetch();
    } catch (error) {
      setAcpId(previousAcpId);
      setErrors([error instanceof Error ? error.message : 'Não foi possível salvar o ACP']);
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
      {backendKind === 'model' ? <RuntimeModelNotice selectedModel={selectedModel} /> : null}
      {errors.length ? <p role="alert">{errors.join('; ')}</p> : null}
      {runtime.data ? (
        <p className="lk-agent-runtime__status">
          Configuração efetiva carregada. Tools são autorizadas em Capacidades; as decisões de cada conversa aparecem na execução.
        </p>
      ) : null}
      <section className="lk-agent-runtime__flow" aria-label="Ciclo de vida do Agent">
        <h2>Ciclo de vida do Agent</h2>
        <p>Automatize o comportamento deste Agent com Hooks — reaja a mensagens, chamadas de Tool e eventos de sessão sem alterar o backend selecionado.</p>
        <ScopedHookConfiguration owner={{ type: 'agent', id: agent.id }} inheritedScopes={['user', 'project']} />
      </section>
    </div>
  );
}

function RuntimeModelNotice({ selectedModel }: { selectedModel?: RuntimeModel }) {
  if (!selectedModel) return null;
  return (
    <section className="lk-agent-runtime__notice" aria-label="Modelo selecionado">
      <strong>{selectedModel.name}</strong>
      <p>
        Executado via {selectedModel.provider?.name ?? 'provedor não informado'}. As Tools autorizadas em Capacidades ficam disponíveis para este Agent durante
        a conversa.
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
              </option>
            ))}
          </select>
          {search && !visibleModels.length ? <p>Nenhum modelo encontrado.</p> : null}
        </>
      ) : null}
    </section>
  );
}
