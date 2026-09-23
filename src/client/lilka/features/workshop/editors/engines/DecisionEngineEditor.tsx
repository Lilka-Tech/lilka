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
  if (query.isLoading)
    return (
      <main className="lk-agent-runtime">
        <p>Carregando engine…</p>
      </main>
    );
  if (!engine || !graph)
    return (
      <main className="lk-agent-runtime">
        <p>Engine não encontrada neste projeto.</p>
      </main>
    );
  const persist = async () => {
    const parsed = DecisionGraphV1Schema.safeParse(graph);
    if (!parsed.success) return setError(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
    try {
      await save.mutateAsync({
        id: engine.id,
        projectId,
        expectedRevision: engine.revision,
        name,
        description,
        graph: parsed.data,
      });
      setError(null);
      await utils.decisionEngineRouter.list.invalidate({ projectId });
      await utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };
  return (
    <main className="lk-agent-runtime" aria-label={`Engine ${engine.name}`}>
      <header>
        <h2>{engine.name}</h2>
        <p>
          Fluxo reutilizável para modelos que oferecem decisões tipadas. O Agent escolhe esta engine em Execução; as Tools e respostas prontas continuam no
          Agent.
        </p>
      </header>
      <section className="lk-agent-runtime__flow" aria-label="Como esta engine funciona">
        <h3>Como funciona em uma conversa</h3>
        {engine.isDefault ? (
          <ol>
            <li>
              <strong>Escolher.</strong> O modelo seleciona uma Tool autorizada, uma resposta pronta ou encerra como bloqueado.
            </li>
            <li>
              <strong>Executar.</strong> Se escolheu uma Tool, a engine prepara os argumentos e o runtime confere permissão e entrada.
            </li>
            <li>
              <strong>Decidir de novo.</strong> O resultado volta ao modelo. Ele pode usar outra Tool, devolver o resultado ou encerrar.
            </li>
          </ol>
        ) : (
          <p>
            Esta engine começa em {graph.entryNodeId ?? 'nenhuma etapa'} e possui {graph.nodes.length} etapas e{' '}
            {graph.edges.filter((edge) => edge.enabled).length} caminhos ativos. Abra a edição abaixo para ver cada resultado e seu destino.
          </p>
        )}
        <p>
          Limites atuais: até {graph.maxSteps} etapas e {graph.maxProviderCalls} decisões por execução. Ao atingir um limite, a execução para.
        </p>
      </section>
      {engine.isDefault ? (
        <p>Esta engine é o padrão de novos Agents System 1. Para mudar o fluxo sem alterar o padrão, crie outra engine na lista do Workshop.</p>
      ) : (
        <>
          <label>
            Nome da engine
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            O que ela faz
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} />
          </label>
          <fieldset className="lk-agent-runtime__limits">
            <legend>Limites do loop</legend>
            <label>
              Máximo de etapas
              <input
                type="number"
                min={1}
                max={256}
                value={graph.maxSteps}
                onInput={(event) =>
                  setGraph({
                    ...graph,
                    maxSteps: Number(event.currentTarget.value),
                  })
                }
              />
            </label>
            <label>
              Máximo de decisões
              <input
                type="number"
                min={1}
                max={256}
                value={graph.maxProviderCalls}
                onInput={(event) =>
                  setGraph({
                    ...graph,
                    maxProviderCalls: Number(event.currentTarget.value),
                  })
                }
              />
            </label>
          </fieldset>
          <details className="lk-agent-runtime__graph-editor">
            <summary>Personalizar perguntas, resultados e caminhos</summary>
            <DecisionGraphEditor graph={graph} onChange={setGraph} errors={error ? [error] : []} />
          </details>
          {error ? <p role="alert">{error}</p> : null}
          <button type="button" disabled={save.isPending} onClick={() => void persist()}>
            Salvar engine
          </button>
        </>
      )}
    </main>
  );
}
