# Plano de Robustez, Benchmarks e Evolução do Harness Lilka

> **Objetivo Estratégico:** Tornar o Lilka consistentemente mais robusto que harnesses de mercado no mesmo modelo e construir evidência empírica reproduzível (Fronteira de Pareto) de que **modelos mais baratos/fracos + harness Lilka alcançam qualidade de modelos de ponta com melhor custo-benefício**.
>
> **Base técnica:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-robustness-plan/profiling.md)

---

## Prioridade Geral (Ordem de Execução)

| Prioridade | Fase | Foco Principal | Por Que Nesta Ordem |
| --- | --- | --- | --- |
| **P0** | Estabilização do Runtime + Critérios de Capabilities nas Skills | Corrigir stalls SSE, consolidar progressive discovery + Code Mode do `lilkagent` e introduzir a Matriz de Decisão de Capabilities em todas as skills do Lilka | Evita que benchmarks maiores meçam bugs conhecidos de transporte/prompt em vez da capacidade real do harness |
| **P1** | Motor de Medição, Evolução Longitudinal e Fronteira de Pareto | Diff entre rodadas (`bench-01..N`), métricas Pareto (`Model × Harness`), eficácia de rework, taxa de reuso real e visualização clara | Garante que cada melhoria futura no Lilka seja medida objetivamente, sem achismo |
| **P2** | Benchmarks Mais Difíceis + Harnesses Mais Famosos | Ativar Harbor + Docker com **Terminal-Bench 2.0**, **SWE-bench Pro / FeatureBench**, expandir `hard-stateful-v2` (10 tarefas) e incluir `gemini-cli`, `aider`, `goose`, `openhands`, `cline` | Elimina saturação e viés de amostra pequena (`n=6`), gerando comparação real com líderes do mercado |
| **P3** | Experimento Controlado da Tese Pareto (`3 Tiers de Modelo × 5+ Harnesses`) | Rodar matriz `Fraco/Barato × Workhorse × Frontier` nos benchmarks padronizados e publicar prova quantitativa | Entrega a prova definitiva de qualidade de ponta com modelos menores via harness |

---

## P0 — Robustez Base do Harness e Critérios Claros nas Skills (Crítico)

### P0.1 — Resiliência de Transporte SSE (Eliminar Paridade Negativa vs Bridge)
- **Problema:** `lilka-meta` sofreu 7–10 retries SSE por stalls silenciosos de 120s enquanto `claude-code`/`codex`/`opencode` tiveram 0 retries via `:generateContent`.
- **Abordagem técnica:**
  1. Em [stream-idle-timeout.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/stream-idle-timeout.ts), separar timeouts distintos para `waiting_first_chunk` (ex.: 40s) e `waiting_next_chunk` (ex.: 90s), mantendo pausa ativa durante tools em voo (`StreamIdlePauseTracker`).
  2. Em [ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts), após 1 falha de stall/socket-drop em `streamText`, executar fallback automático daquela chamada para `generateText` (não-streaming), registrando evento de telemetria `stream-fallback-nonstreaming`.
- **Critério de validação:** Teste unitário simulando stall em `waiting_first_chunk` + queda de socket mid-stream validando fallback bem-sucedido; `retryCount` por timeout caindo para ~0 em rodada smoke com `gemini-3-flash-preview`.

### P0.2 — Descoberta Progressiva Pura + Code Mode no `lilkagent` (`lilka-meta`)
- **Problema:** Garantir que `lilka-meta` exercite exatamente a configuração canônica de produção (`lilkagent` semeado com descoberta progressiva pura e Code Mode) tanto no CLI quanto no Harbor, mantendo o prompt inicial enxuto e a orquestração de Lines consistente.
- **Abordagem técnica:**
  1. Em [discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts), manter descoberta progressiva pura com Code Mode ativo no `lilkagent`, garantindo descoberta confiável de tools de workspace e control-plane (`create_agent`, `create_line`, `create_station`, `create_task`, `list_tools`) sob orçamento compacto de tokens de primeiro turno.
  2. Alinhar o adaptador Harbor ([lilka_agent.py](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/lilka_agent.py)) ao mesmo harness canônico `lilka-meta` com descoberta progressiva pura.
- **Critério de validação:** Testes unitários em `discovery-tool-set.builder.test.ts` e `lilka_agent.py` confirmando descoberta progressiva pura + Code Mode no `lilkagent`; `lilka-meta` usando Lines em tarefas multi-arquivo sem bypass.

### P0.3 — Matriz de Decisão de Capabilities nas Skills do Lilka (Hook vs Tool vs Skill vs MCP vs Teste vs Line)

**Princípio fundamental (alinhado ao runtime do Lilka):**
Para o modelo em tempo de execução, **chamar uma tool de MCP e chamar uma tool de `.agents/tools/` é idêntico** (ambas entram no mesmo catálogo de [discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts#L225-L227) com nome + JSON schema + retorno). Portanto, o critério de decisão **não** é a sintaxe de chamada, e sim: **escopo de reuso, garantia de obrigatoriedade (enforcement), propriedade de fronteira externa e natureza determinística vs julgamento**.

#### Matriz de Decisão Canônica (a ser codificada nas skills sem viés de benchmark)

| Primitiva | Quando Usar (Critério Objetivo) | Teste Rápido de Validação | Quando **NÃO** Usar (Anti-padrão) |
| --- | --- | --- | --- |
| **Teste (`test/*.test.ts`) ou comando shell pontual** | Verificações específicas de uma tarefa, módulo, algoritmo ou requisito funcional (ex.: trava otimista, rollback de DAG, parser DSL) | *"Isso valida o comportamento de um arquivo/feature específica?"* → **Sim** | Promover assertivas de uma tarefa para `.agents/tools/` (ex.: `verify_concurrency_constraints` acoplada a `src/concurrency.ts`) |
| **Hook (`.agents/hooks/`)** | Invariantes **não-contornáveis** ligados ao ciclo de vida (antes/depois de editar, rodar shell, encerrar turno): bloqueio de paths protegidos, bloqueio de comandos destrutivos, gate automático de lint/typecheck/segredos pós-edição | *"Se o agente esquecer de chamar isso, o invariante pode ser violado?"* → **Sim, tem que disparar automaticamente** | Lógica que exige escolha de argumentos pelo modelo ou análise semântica longa |
| **Project Tool (`.agents/tools/`)** | Operações **determinísticas, parametrizáveis e reutilizáveis no repositório inteiro** que múltiplas tarefas e estações chamarão (ex.: `run_project_gates({ scope })`, `check_repo_invariants({ paths, rules })`, `inspect_schema_diff()`) | **Regra das 3 Tarefas:** *"3+ tarefas futuras e diferentes neste repo reutilizariam essa tool sem editar seu código?"* → **Sim** | Tool criada para 1 tarefa ou 1 arquivo específico; wrapper raso de um único comando shell simples (`bun test`) |
| **MCP Server** | Integração com **sistema externo, serviço stateful, autenticação/credenciais ou protocolo de terceiros** (Jira, GitHub, Datadog, Postgres, Browser, Slack). **Pode e deve ser específico do domínio/serviço** | *"Depende de API/estado/autenticação externa ao workspace local ou serviço dedicado?"* → **Sim** | Reimplementar localmente em `.agents/tools/` o que já existe como conector MCP (ou criar MCP para ler arquivo local) |
| **Skill (`.agents/skills/`)** | **Julgamento de engenharia, metodologia, checklists, convenções arquiteturais e playbooks** que guiam decisões não-determinísticas | *"Um script determinístico consegue decidir sozinho?"* → **Não, exige raciocínio contextual** | Tentar garantir invariantes mecânicos rígidos apenas com texto em skill (texto sofre drift) |
| **Command (`.agents/commands/`)** | Atalho explícito disparado pelo usuário para iniciar um fluxo recorrente com parâmetros | *"É um gatilho humano recorrente?"* → **Sim** | Conhecimento passivo que o agente deveria consultar autonomamente (isso é Skill) |
| **Line + `quality_gate`** | Separação estrutural **`autor != verificador`** com contexto isolado e loop de retrabalho limitado (`maxRetries`) para trabalho multi-arquivo ou de alto risco | *"O mesmo contexto que escreveu o código pode ter viés de confirmação ao revisá-lo?"* → **Sim** | Criar uma Line nova por tarefa (construir **1 Line reutilizável** com prompts genéricos que leem requisitos do input) |

#### Arquivos de Skill a Atualizar de Forma Sincronizada
1. **Skill core de produção (enviada a todo usuário Lilka):** [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) — adicionar seção dedicada **"Choosing the Right Primitive (Test vs Hook vs Tool vs MCP vs Skill vs Line)"** com a matriz acima, a **Regra das 3 Tarefas** para `.agents/tools/` e exemplos claros de certo vs errado.
2. **Skills do repositório:** [.agents/skills/lilka-harness-engineer/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/SKILL.md) e [.agents/skills/lilka-agent-agency-architect/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-agent-agency-architect/SKILL.md) — alinhar a mesma matriz e reforçar prompts de agentes **agnósticos à tarefa** (nunca hardcodar nome de arquivo/feature em `systemPrompt`).
3. **Skill de benchmark Meta:** [test/benchmarks/skills/lilka-meta/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/skills/lilka-meta/SKILL.md) — remover o incentivo a criar tools por pedido (`verify_request_constraints` ad-hoc); orientar explicitamente:
   - Regras de uma tarefa específica → testes automatizados do projeto (`test/*.test.ts`).
   - Proteções obrigatórias que não podem falhar por esquecimento → Hook (`.agents/hooks/`).
   - Verificador determinístico que se aplica ao repositório inteiro → 1 Project Tool parametrizada e reutilizável (só se passar na Regra das 3 Tarefas).
   - Verificação semântica/adversarial → `quality_gate` em Line reutilizável (`author != verifier`).

- **Critério de validação P0.3:** `bun run check` verde + inspeção dos artefatos criados em nova rodada `hard-bench-07`: **0 tools acopladas a uma única tarefa/arquivo**, reuso de Line/hooks/tools em `t=2..6` (`cross_task_reuse_rate >= 70%`).

---

## P1 — Observabilidade, Acompanhamento de Melhorias e Motor de Prova Pareto

### P1.1 — O Que Medir e Visualizar em Cada Evolução do Lilka

Dividir a medição em **4 painéis objetivos** gerados automaticamente a cada rodada em `test/benchmarks/analyze.ts`:

1. **Placar de Qualidade & Integridade (Dual-Score):**
   - `pass@1` e `pass^k` (consistência sob `k=3` repetições — mede robustez real, não sorte de 1 tentativa).
   - **Separação explícita no Layer 2:** `Task-Local Pass %` (cada tarefa avaliada isoladamente) vs `Cumulative Repo Pass %` (integridade acumulada `1..t`), evitando que 1 deslize inicial esconda melhorias em `H3..H6`.
   - `Invariant Violation %` e `False-Positive Completion %` (modelo disse "pronto" com testes/invariantes quebrados).
2. **Eficiência, Custo e Fronteira de Pareto (`Model Tier × Harness`):**
   - `Mean USD/task`, `USD/Pass`, `Cache Hit %`, `1st-Turn Input Tokens` (custo fixo do harness no prompt inicial) e `Mediana ms` quebrada em `boot / llmWait / toolExec`.
   - **Métricas da Tese Pareto (ancoradas nos peers de mercado no mesmo modelo):**
     - `Harness Uplift Δ = Score(Model_S + lilka-meta) - Score(Model_S + Peer_Ref)` (usando o peer controlado mais forte no mesmo modelo, como `claude-code`, `goose` ou `opencode`)
     - `Frontier Gap Closure % = (Score(Model_S + lilka-meta) - Score(Model_S + Peer_Ref)) / (Score(Model_Frontier + Peer_Ref) - Score(Model_S + Peer_Ref))`
     - `Frontier Parity % = Score(Model_S + lilka-meta) / Score(Model_Frontier + Best_Peer)` (permanece bem definida mesmo quando `Small + Peer` iguala o Frontier)
     - `Cost Efficiency Ratio = USD_per_Pass(Model_Frontier + Best_Peer) / USD_per_Pass(Model_S + lilka-meta)`
     - Gráfico **Pareto Frontier (`Score %` vs `USD / tarefa`)** em relatório HTML/SVG interativo + Mermaid `xychart-beta` no Markdown.
3. **Eficácia Interna do Harness `lilka-meta` (Diagnóstico Acionável e Self-Authoring ROI):**
   - `Tool Error %` por categoria (`not_found`, `validation`, `execution`, `timeout`).
   - `Retry Count` (erros de transporte/SSE) e `Fallback Count`.
   - **`Rework Efficacy %`:** proporção de ciclos em que `quality_gate` devolveu `changes_required` e o `Implementer` converteu um resultado inicialmente falho em `PASS` (prova causal do valor das Lines).
   - **`Cross-Task Reuse Rate %`:** proporção de artefatos criados em `t=1..k` que foram efetivamente invocados em tarefas subsequentes `t' > t` (penaliza criação de lixo descartável tipo `verify_concurrency_constraints`), consolidada junto à comparação de ROI contra o peer de referência no mesmo modelo.
4. **Rastreabilidade Longitudinal (`bench-01 -> bench-N`):**
   - Comando `bun test/benchmarks/analyze.ts --history test/benchmarks/reports/` gerando um `leaderboard-history.md` + `dashboard.html` estático mostrando a curva de evolução do Lilka por data/commit (antes/depois de cada mudança P0/P1/P2).

### P1.2 — Alinhamento com a Observabilidade Nativa do App Lilka
- Aproveitar o visualizador **AgentPrism** já existente em [lilkaTraceToAgentPrism.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/conversation-debugger/lilkaTraceToAgentPrism.ts) para inspecionar visualmente traces de falhas difíceis (incluindo `childTraces` de Lines) e evoluir [query-analytics-dashboard.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/query-analytics-dashboard.use-case.ts) (P1 secundário) para exibir também `costUsd`, `cacheHitRate`, `reworkCount` e `toolErrorRate` no dashboard do produto.

- **Critério de validação P1:** Testes unitários cobrindo cálculos de `Frontier Gap Closure %`, `Rework Efficacy %`, `Cross-Task Reuse Rate %` e diff longitudinal; geração automática de relatório Markdown + `dashboard.html` sobre `hard-bench-02..06`.

---

## P2 — Benchmarks Mais Difíceis e Expansão de Harnesses Famosos

### P2.1 — Ativar Execução Padronizada via Harbor + Docker (Benchmarks da Indústria)
1. **Infraestrutura local:** iniciar Docker Desktop (ou `lima`), instalar `harbor` (`uv tool install harbor`) e validar build/tarball Linux de `lilka-cli` usado em [install-lilka.sh.j2](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/install-lilka.sh.j2).
2. **Suíte Externa 1 — Terminal-Bench 2.0 (Calibrado → Completo):**
   - Rodar primeiro um corte estratificado de **15–20 tarefas hard** (engenharia de software, debug, scripting, build systems, segurança) com `k=1` (triagem rápida) e depois `k=3` nos melhores candidatos.
   - Objetivo: zero saturação (nenhum harness em 100%) e comparação padronizada direta no formato aceito pela comunidade.
3. **Suíte Externa 2 — SWE-bench Pro (Public Hard Subset, 15–20 tarefas) e/ou FeatureBench (10–15 tarefas):**
   - **SWE-bench Pro** (Python/TS/Go multi-arquivo) para validar robustez em codebases reais grandes e desconhecidas.
   - **FeatureBench** (features novas do zero com múltiplos arquivos e testes) para avaliar o cenário onde **Lines + reviewers especialistas** mais diferenciam o Lilka de harnesses single-loop.

### P2.2 — Evoluir o Benchmark Stateful Proprietário (`hard-stateful-v2`)
- Expandir de 6 para **10 tarefas acopladas** em um repositório multi-pacote mais realista (~15–20 arquivos: domínio, persistência, fila/scheduler, API/CLI, migrações e auditoria), com:
  - Suíte de testes ocultos adversariais (concorrência, idempotência, regressão entre módulos, orçamento de latência/memória).
  - Pontuação dupla (`Task-Local Pass %` + `Cumulative Integrity %`).
  - Persistência simétrica para todos os harnesses (`.agents/` vs `CLAUDE.md/.claude/` vs `AGENTS.md` vs `.aider.conf.yml` vs `.goose/`).
- **Por que manter esta suíte junto com Harbor:** Terminal-Bench e SWE-bench Pro são *single-shot* (container descartado a cada tarefa); somente `hard-stateful-v2` mede **amortização Layer 2** — o ganho composto de o agente construir seu próprio harness (hooks + tools reutilizáveis + Line) na tarefa 1 e colher o retorno nas tarefas 2..10.

### P2.3 — Matriz de Harnesses Famosos (Mesmo Modelo Controlado) + Baseline Cache

| Onda | Harnesses | Protocolo / Integração | Observação |
| --- | --- | --- | --- |
| **Onda 1 (Núcleo padrão)** | `lilka-meta`, `claude-code`, `goose`, `opencode`, `codex`, `gemini-cli` | CLI nativo (`lilkagent` com descoberta progressiva pura + Code Mode) + Gemini Bridge ([multi-harness-runner.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/adapters/multi-harness-runner.ts)) | Matriz canônica padrão do experimento Pareto |
| **Onda 2 (Extensão CLI)** | **`aider`** | OpenAI-compat bridge ([gemini-bridge-openai.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/adapters/gemini-bridge-openai.ts)) + Harbor | Harness open-source adicional compatível com controle de mesmo modelo |
| **Onda 3 (Via Harbor)** | **`openhands`**, **`cline`** | Adaptadores oficiais nativos do Harbor | Referências líderes em SWE-bench e Terminal-Bench; entram automaticamente ao rodar no Harbor |
| **Fora do controle same-model** | `cursor-cli` (opcional futuro) | Coorte separada `end_to_end_product` | Apenas se houver conta pessoal desvinculada da conta corporativa |

- **Baseline Cache (`test/benchmarks/baselines/<suiteId>/<model>/<harness>.json`):**
  - Antes de executar qualquer célula peer (não-`lilka-meta`), o orquestrador Pareto verifica se já existe cache em `test/benchmarks/baselines/<suiteId>/<model>/<harness>.json` com `>= maxTasks` execuções. Quando presente (e sem `--force-rerun`), carrega o baseline com **$0 de gasto incremental de API** e registra diretamente em `checkpoint.json` e `pareto-combined.json`.
  - `lilka-meta` é sempre executado do zero para medir diretamente cada evolução do harness Lilka.

- **Critério de validação P2:** Todos os harnesses da Onda 1 + Onda 2 passando em smoke test no mesmo modelo com 0 erros de bridge/autenticação; primeira rodada completa em **Terminal-Bench 2.0 (subset 15–20)** e **`hard-stateful-v2`** com nenhum harness saturando em 100%.

---

## P3 — Experimento Controlado da Tese Pareto (`Modelo Menor + lilka-meta` vs `Modelo Frontier`)

### Desenho Experimental
Rodar a matriz **`3 Tiers de Modelo × 6 Harnesses`** (`lilka-meta`, `claude-code`, `goose`, `opencode`, `codex`, `gemini-cli`) no corte padronizado de **Terminal-Bench 2.0 / SWE-bench Pro** + **`hard-stateful-v2`** (com orçamento controlado por [config.yaml](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/config.yaml) e reutilização de baselines em cache para peers):

| Tier de Modelo | Modelo Candidato (Chave Já Ativa) | Custo Ref. (In / Out por 1M) | Papel no Experimento |
| --- | --- | --- | --- |
| **Tier 1 — Fraco / Ultra-barato** | `gemini-2.5-flash-lite` (ou `gemini-3.5-flash-lite` / SLM open-weight via OpenRouter) | ~$0.10 / $0.40 | Provar quanto um modelo pequeno sobe com `lilka-meta` (descoberta progressiva pura + Code Mode) |
| **Tier 2 — Workhorse** | `gemini-3-flash-preview` | $0.50 / $3.00 | Principal candidato a empatar/superar Frontier + peer padrão por fração do custo |
| **Tier 3 — Frontier (Âncora)** | `gemini-3.1-pro-preview` (e opcionalmente `claude-sonnet-4-5` / `gpt-5`) | $2.00 / $12.00 | Linha de corte de qualidade "topo de linha" rodando em `claude-code`, `goose`, `opencode`, `codex`, `gemini-cli` |

### Critérios de Sucesso da Tese (O Que Define "Provado")
1. **Same-Model Dominance:** Em `gemini-3-flash-preview` e no Tier 1, `lilka-meta` empata ou supera os harnesses líderes (`claude-code`, `goose`, `opencode`, `codex`, `gemini-cli`) em `pass@1`, `pass^3` e menor violação de invariantes.
2. **Pareto Frontier Win:** `Tier 2 (Flash) + lilka-meta` atinge **`Frontier Parity >= 85–100%`** em relação a `Tier 3 (Pro/Frontier) + Best_Peer` com **<= 50% do custo por tarefa aprovada (`USD/Pass`, `Cost Efficiency Ratio >= 2.0x`)**, ou `Tier 1 (Flash-Lite) + lilka-meta` fecha **>= 50% do gap** até o Tier 2/3.
3. **Efeito Composto Layer 2:** Em `hard-stateful-v2` (`t=1..10`), o custo marginal e a taxa de erro do `lilka-meta` caem de `t=1` para `t=10` com `Cross-Task Reuse Rate >= 70%`, enquanto harnesses sem self-authoring degradam em invariantes ao longo do histórico.

---

## Próximos Passos Imediatos Recomendados

1. **Executar P0 (estimativa: 1 ciclo focado, paralelizando 3 subagents):**
   - Subagent A: Resiliência SSE (`waiting_first_chunk` + fallback automático para `generateText`).
   - Subagent B: Descoberta progressiva pura + Code Mode no `lilkagent` e alinhamento do adaptador Harbor (`lilka_agent.py`) ao harness canônico `lilka-meta`.
   - Subagent C: Atualizar [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts), [.agents/skills/lilka-harness-engineer/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/SKILL.md), [.agents/skills/lilka-agent-agency-architect/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-agent-agency-architect/SKILL.md) e [test/benchmarks/skills/lilka-meta/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/skills/lilka-meta/SKILL.md) com a Matriz de Decisão de Capabilities.
   - Validar imediatamente com `bun run check` + rodada rápida com `lilka-meta` contra peers em cache para confirmar uso de Lines e 0 tools descartáveis.
2. **Executar P1 em paralelo/sequência imediata:** atualizar `test/benchmarks/analyze.ts` com placar longitudinal, dual-score, `Rework Efficacy %`, `Cross-Task Reuse Rate %`, `Frontier Parity %` e gerador de relatório/gráfico Pareto (`Model × Harness`) ancorado nos peers.
3. **Executar P2:** subir Docker + instalar `harbor`, `aider`, `gemini-cli` e `goose`; popular Baseline Cache e rodar piloto em **Terminal-Bench 2.0 (15–20 tarefas hard)** + **SWE-bench Pro / FeatureBench** + **`hard-stateful-v2`**.
4. **Executar P3:** disparar a matriz `3 Tiers × 6 Harnesses` com budget cap + Baseline Cache configurado e publicar o relatório final da Fronteira de Pareto.
