import { type CSSProperties, useEffect, useState } from 'react';
import { DecisionGraphEditor } from '@/client/lilka/features/workshop/editors/agents/DecisionGraphEditor';
import '@/client/lilka/features/workshop/editors/agents/decision-graph.css';
import { trpc } from '@/client/lilka/service';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';

// The engine editor renders directly inside the workshop pane, which is
// `overflow: hidden`. Unlike the other resource editors it does not go through
// `ResourceEditorShell` (whose content area already scrolls), so it needs its own
// flex-filling scroll container — otherwise tall content (e.g. the expanded graph
// editor) overflows the viewport with no way to scroll down.
const engineScrollAreaStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  background: 'var(--lk-bg-2)',
};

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
      <div style={engineScrollAreaStyle}>
        <main className="lk-agent-runtime">
          <p>Carregando engine…</p>
        </main>
      </div>
    );
  if (!engine || !graph)
    return (
      <div style={engineScrollAreaStyle}>
        <main className="lk-agent-runtime">
          <p>Engine não encontrada neste projeto.</p>
        </main>
      </div>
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
    <div style={engineScrollAreaStyle}>
      <main className="lk-agent-runtime" aria-label={`Engine ${engine.name}`}>
        <header>
          <h2>{engine.name}</h2>
          <p>
            Fluxo reutilizável para modelos System 1. Esse tipo de modelo não gera texto: ele responde escolhendo um candidato (Choice), dizendo sim/não (Bool)
            ou devolvendo uma pontuação (Score). O Agent escolhe esta engine em Execução; as Tools e respostas prontas continuam no Agent.
          </p>
        </header>
        <section className="lk-agent-runtime__flow" aria-label="Como esta engine funciona">
          <h3>Como funciona em uma conversa</h3>
          <p>
            Em cada etapa é <strong>injetado no modelo</strong>:
          </p>
          <ul className="lk-agent-runtime__inject-list">
            <li>o <strong>system prompt</strong> do Agent;</li>
            <li>as <strong>Tools disponíveis no Agent</strong>;</li>
            <li>a <strong>pergunta da etapa</strong> + a <strong>solicitação do usuário</strong>.</li>
          </ul>
          <p>
            O modelo recebe <strong>todas as perguntas de uma vez</strong>, responde cada uma (escolhendo um candidato, sim/não ou pontuação) e{' '}
            <strong>já faz a escolha e a execução em seguida</strong> — seguindo para a próxima etapa conforme cada resposta.
          </p>
          <p>
            Além de candidatos fixos, uma pergunta de escolha pode oferecer <strong>catálogos dinâmicos</strong>: <em>Tool autorizada</em> (as Tools do Agent),{' '}
            <em>Resultado anterior</em> (saídas de Tools já executadas no turno) e <em>Resposta pronta</em> — que{' '}
            <strong>vem das Default Responses configuradas no próprio Agent</strong>, entregues diretamente sem chamar uma Tool.
          </p>
          <aside className="lk-agent-runtime__callout" aria-label="Onde ficam as respostas prontas">
            <strong>Onde está a "resposta pronta" que o Agent pode enviar ao usuário?</strong>
            <p>
              As respostas prontas <strong>não ficam nesta engine</strong> — elas são as <strong>Default responses</strong> configuradas no próprio Agent, na
              aba <strong>Prompt</strong> (Workshop → Agents → seu Agent → Prompt → seção "Default responses"). Cada uma é um texto pré-escrito com um
              identificador.
            </p>
            <p>
              Quando uma pergunta de escolha inclui a fonte <em>Resposta pronta</em> (<code>default_responses</code>), a engine injeta esse catálogo como
              candidatos <code>default:&lt;id&gt;</code>. Se o modelo escolher um deles, o fluxo segue pelo caminho dessa resposta (no preset, para o terminal{' '}
              <strong>Entregar a resposta pronta escolhida</strong>) e o texto é <strong>enviado diretamente ao usuário, sem chamar Tool</strong>.
            </p>
          </aside>
          <p>
            Esta engine começa em <strong>{graph.entryNodeId ?? 'nenhuma etapa'}</strong>, tem {graph.nodes.length} etapas e{' '}
            {graph.edges.filter((edge) => edge.enabled).length} caminhos ativos.
            {engine.isDefault
              ? ' Veja abaixo cada pergunta, suas respostas e o destino de cada uma.'
              : ' Edite abaixo cada pergunta, suas respostas e para onde cada resposta segue.'}
          </p>
          <p>
            Limites atuais: até {graph.maxSteps} etapas e {graph.maxProviderCalls} decisões por execução. Ao atingir um limite, a execução para.
          </p>
        </section>
        {engine.isDefault ? (
          <>
            <p className="lk-agent-runtime__revision">
              Esta engine é o padrão de novos Agents System 1 e é exibida apenas para leitura. Para mudar o fluxo sem alterar o padrão, crie outra engine na
              lista do Workshop.
            </p>
            <section className="lk-agent-runtime__graph-editor" aria-label="Configuração da engine padrão (somente leitura)">
              <DecisionGraphEditor graph={graph} onChange={() => undefined} preview />
            </section>
          </>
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
            <section className="lk-agent-runtime__graph-editor" aria-label="Perguntas, respostas e caminhos">
              <DecisionGraphEditor graph={graph} onChange={setGraph} errors={error ? [error] : []} />
            </section>
            {error ? <p role="alert">{error}</p> : null}
            <button type="button" disabled={save.isPending} onClick={() => void persist()}>
              Salvar engine
            </button>
          </>
        )}
      </main>
    </div>
  );
}
