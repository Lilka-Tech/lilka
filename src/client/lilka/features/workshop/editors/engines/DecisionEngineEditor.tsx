import { useEffect, useState } from 'react';
import { DecisionGraphEditor } from '@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor';
import '@/client/lilka/features/workshop/editors/agents/decision-graph.css';
import { trpc } from '@/client/lilka/service';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

export function DecisionEngineEditor({ engineId, projectId }: { engineId: string; projectId: string }) {
  const query = trpc.decisionEngineRouter.list.useQuery({ projectId });
  const engine = query.data?.find((item) => item.id === engineId);
  const utils = trpc.useUtils();
  const save = trpc.decisionEngineRouter.update.useMutation();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [graph, setGraph] = useState<DecisionGraphV1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!engine) return;
    setName(engine.name);
    setDescription(engine.description);
    setGraph(engine.graph);
    setError(null);
  }, [engine?.id, engine?.revision]);
  if (query.isLoading) return <main className="lk-agent-runtime"><p>Carregando engine…</p></main>;
  if (!engine || !graph) return <main className="lk-agent-runtime"><p>Engine não encontrada neste projeto.</p></main>;
  const persist = async () => {
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    if (!parsed.success) return setError(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
    try {
      await save.mutateAsync({ id: engine.id, projectId, expectedRevision: engine.revision, name, description, graph: parsed.data });
      setError(null);
      await utils.decisionEngineRouter.list.invalidate({ projectId });
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };
  return <main className="lk-agent-runtime" aria-label={`Engine ${engine.name}`}>
    <header><h2>{engine.name}</h2><p>Esta engine controla o ciclo de decisão dos Agents System 1: escolhe uma ação, executa uma Tool autorizada quando necessário e decide se repete ou encerra. Agentes que a selecionam recebem este fluxo versionado.</p></header>
    {engine.isDefault ? <p>Esta é a engine padrão. Crie outra engine no Workshop para personalizar o fluxo.</p> : <>
      <label>Nome da engine<input value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>O que ela faz<textarea value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <fieldset className="lk-agent-runtime__limits"><legend>Limites do loop</legend>
        <label>Máximo de etapas<input type="number" min={1} max={256} value={graph.maxSteps} onInput={(event) => setGraph({ ...graph, maxSteps: Number(event.currentTarget.value) })} /></label>
        <label>Máximo de decisões<input type="number" min={1} max={256} value={graph.maxProviderCalls} onInput={(event) => setGraph({ ...graph, maxProviderCalls: Number(event.currentTarget.value) })} /></label>
      </fieldset>
      <details className="lk-agent-runtime__graph-editor"><summary>Editar perguntas e caminhos</summary>
        <DecisionGraphEditor graph={graph} onChange={setGraph} errors={error ? [error] : []} />
      </details>
      {error ? <p role="alert">{error}</p> : null}
      <button type="button" disabled={save.isPending} onClick={() => void persist()}>Salvar engine</button>
    </>}
  </main>;
}
