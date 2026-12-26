# Profiling — Plano de Robustez, Benchmarks e Critérios de Capabilities do Lilka

> **Escopo:** Levantamento técnico embasado em evidências do repositório, execuções `hard-bench-02..06`, ecossistema externo de benchmarks/harnesses e auditoria das skills de produção do Lilka.

---

## 1. Linha de Base Empírica Atual (`hard-stateful`, `gemini-3-flash-preview`)

Resultados observados em [report.md](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/reports/hard-bench-06/analysis/report.md) (42 runs combinados, 6 tarefas acopladas `H1..H6`) e [pilot-results.json](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/reports/hard-bench-05/pilot-results.json):

| Harness | Modo / Execução | `pass@1` Cumulativo | Testes Ocultos | Viol. Invariantes | Tool Err % | Retries SSE | Rework Loops | Custo Total | Mediana (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `claude-code` | Bridge `:generateContent` | **66.7% (4/6)** | 95 | **16.7%** | **0.0%** | 0 | 0 | $0.6731 | 92.7s |
| `lilka-base-hybrid` (`bench-05`) | CLI `hybrid`, 1ª rodada | **66.7% (4/6)** | 94 | 33.3% | 5.3% | 0 | 0 | ~$0.61 | ~140s |
| `opencode` | Bridge `:generateContent` | 33.3% (2/6) | 95 | 58.3% | 0.0% | 0 | 0 | $0.6835 | **66.8s** |
| `codex` | Bridge `:generateContent` | 16.7% (1/6) | 90 | 58.3% | 0.0% | 0 | 0 | $0.6065 | 80.4s |
| `lilka-base` (`bench-02`) | CLI `progressive` | 16.7% (1/6) | 95 | 100.0% | 9.8% | 0 | 0 | $0.5259 | 183.5s |
| `lilka-base-hybrid` (`bench-06`) | CLI `hybrid`, 2ª rodada | 16.7% (1/6) | 93 | 91.7% | 8.6% | **7** | 0 | $0.7240 | 204.6s |
| `lilka-meta` (`bench-04`) | CLI `progressive` + skill | 0.0% (0/6) | 80 | **16.7%** | 11.2% | 0 | 0 | $0.5288 | 401.7s |
| `lilka-meta-hybrid` (`bench-06`) | CLI `hybrid` + skill | 0.0% (0/6) | 66 | 91.7% | 6.7% | **10** | **2** | $0.7303 | 357.7s |

### Causas-Raiz Verificadas no Código

1. **Fragilidade do SSE streaming vs `:generateContent`:**
   - `claude-code`, `codex` e `opencode` rodam via bridge local usando `:generateContent` (0 retries, 0 stalls).
   - O Lilka usa SSE streaming com timeout ocioso único de 120s para `waiting_first_chunk` e `waiting_next_chunk` em [stream-idle-timeout.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/stream-idle-timeout.ts#L11-L65) e sem fallback automático para `generateText` em [ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts#L208-L236). Isso gerou **7 retries** em `lilka-base-hybrid` e **10 retries** em `lilka-meta-hybrid` no `hard-bench-06`.
2. **Assimetria de entrega de tools entre Orquestrador e Estações:**
   - Em [discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts#L50-L85), `HYBRID_CORE_DIRECT_TOOL_NAMES` promove `file_write`, `file_edit_range`, `run_shell`, `create_task` e `wait_for_task`, enquanto `DIRECT_CONTROL_PLANE_TOOL_NAMES` (`list_agents`, `create_agent`, `list_lines`, `create_line`, `create_station`, `update_station`, `update_line`, `list_tools`) só são promovidas no modo `direct`.
   - Consequência observada: no `lilka-meta-hybrid`, o orquestrador tinha `file_write` direto à mão e as tools de criação de Line escondidas atrás de `search_tools`, levando o modelo a contornar Lines em 5 de 6 tarefas.
3. **Efeito cascata punitivo na pontuação atual do `hard-stateful`:**
   - Com apenas 6 tarefas cumulativas, um único deslize em `H2` (ex.: um `: any` em `src/ledger.ts`) reprova cumulativamente `H2..H6` (`pass@1` cai de `66.7%` para `16.7%`), mascarando o desempenho local de `H3`, `H4` e `H6`.

---

## 2. Ecossistema de Benchmarks Mais Difíceis e Harnesses Famosos

### Limitações da Suíte Atual (`hard-stateful`)

- Apenas 6 tarefas em 1 repositório TypeScript sintético: alta variância com `n=6` e baixa comparabilidade externa.
- Nenhum benchmark externo padronizado ainda foi executado de ponta a ponta, apesar de a infraestrutura Harbor já existir em [lilka_agent.py](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/lilka_agent.py) (819 linhas) e [install-lilka.sh.j2](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/install-lilka.sh.j2).

### Benchmarks Externos de Alta Dificuldade (Não Saturados em 2025/2026)

| Benchmark | O Que Avalia | Saturação / Dificuldade | Compatibilidade Harbor | Por Que Importa para o Lilka |
| --- | --- | --- | --- | --- |
| **Terminal-Bench 2.0** | 89 tarefas reais em containers Linux (engenharia de software, debug, infra, build, dados, segurança) | Não saturado; leaderboard oficial avalia explicitamente pares **Model + Harness** | **Nativa** (Harbor é o runner oficial) | Comparação direta com `claude-code`, `codex`, `gemini-cli`, `opencode`, `aider`, `openhands`, `goose`, `cline` no mesmo container |
| **SWE-bench Pro (Public)** | 731 tarefas enterprise multi-arquivo (Python, Go, TS, JS; média >100 LOC / 3–4 arquivos; zero vazamento) | Muito difícil (<25% nos modelos de ponta no lançamento; longe de saturar) | **Compatível** (Docker por tarefa / Harbor dataset) | Separa harnesses com exploração/revisão estruturada de loops rasos; ideal para provar fechamento de gap de modelos menores |
| **FeatureBench** | Implementação de features novas do zero (design multi-arquivo + testes, não apenas bugfix) | Muito difícil (~11–20% em modelos de ponta) | **Nativa / Harbor** | Testa diretamente o ponto forte das **Lines** (implementador + reviewers especialistas + quality gates) |
| **`hard-stateful-v2` (Interno)** | 10 tarefas acopladas em repo multi-módulo persistente (`t=1..10`) com regras de invariantes e regressão | Calibrado para 20–65% em workhorse models | Runner local [suites/](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/suites/) | Benchmarks single-shot não medem **amortização Layer 2** (hooks, tools reutilizáveis e Lines criadas uma vez e reutilizadas em `t=2..10`) |

### Prontidão do Ambiente Local e Harnesses Famosos

Verificação direta executada no host macOS:

- **Runtimes de container:** `/Applications/Docker.app` e `/opt/homebrew/bin/lima` estão instalados, mas o daemon Docker está parado (`DOCKER_DOWN`). `uv` (`/Users/caleul/.local/bin/uv`) e `bunx` estão prontos.
- **Harbor:** ainda não instalado (`harbor missing`), instalável em 1 comando via `uv tool install harbor`. Os adaptadores [lilka_agent.py](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/lilka_agent.py) e [dsh_agent.py](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/dsh_agent.py) já existem e precisam apenas passar `--tool-delivery` e preservar `childTraces` / `diagnostics`.
- **Harnesses famosos — matriz de disponibilidade:**
  - **Já integrados e medidos (mesmo modelo):** `claude-code`, `codex` (via `bunx @openai/codex`), `opencode`, `dsh`, `lilka-base`, `lilka-meta`.
  - **Próximos de alto valor (mesmo modelo, sem conta corporativa):**
    1. **`gemini-cli`** (`bunx @google/gemini-cli`) — CLI oficial do Google; roda nativamente na chave Gemini local sem bridge.
    2. **`aider`** (`uv tool install aider-chat`) — referência clássica de edição/git; pluga direto no bridge OpenAI-compatível existente em [gemini-bridge-openai.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/adapters/gemini-bridge-openai.ts).
    3. **`goose`** (`brew install block-goose-cli`) — harness open-source da Block com foco forte em MCP/extensões; comparação direta para o eixo de capabilities do Lilka.
    4. **`openhands`** / **`cline`** — disponíveis como adaptadores oficiais dentro do Harbor para comparações padronizadas em Terminal-Bench 2.0 e SWE-bench Pro.
  - **Restrição operacional:** `cursor-agent` está autenticado em conta corporativa (Paramount) e deve permanecer excluído de rodadas automatizadas salvo autorização explícita com conta pessoal.

---

## 3. Auditoria de Observabilidade e Medição de Melhorias

### O Que Já Existe Hoje

1. **Motor de análise de benchmark ([analyze.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/analyze.ts)):**
   - Já calcula `pass@1`, `pass^k`, `Invariant Viol.`, `False-Pos.`, custo USD ciente de cache (alinhado a [config.yaml](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/config.yaml)), `Tokens/Pass`, `USD/Pass`, medianas de `boot`/`LLM`/`tool`, `Retries`, `Rework Loops`, `Tool Errors by Category`, `Self-Authoring ROI` e curva de amortização `t=1..N`.
2. **Telemetria de trace CLI ([trace.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/run/trace.ts)):**
   - Captura `summary`, `childTraces` (tokens e chamadas de estações filhas de Lines), `selfAuthoring` (`created`, `modified`, `invokedCreatedTools`, `triggeredCreatedHooks`), `diagnostics` (`bootAndTeardownMs`, `llmWaitMs`, `toolExecMs`, `retryCount`, `reworkCount`, `toolErrorsByCategory`).
3. **Observabilidade nativa do produto:**
   - [lilkaTraceToAgentPrism.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/conversation-debugger/lilkaTraceToAgentPrism.ts) já converte traces do Lilka para o visualizador interativo **AgentPrism** (spans por `modelCallId`, tools, reasoning, uso de tokens, custo e snapshots de contexto).
   - [query-analytics-dashboard.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/query-analytics-dashboard.use-case.ts) já agrega execuções dos últimos `N` dias por agente (`executions`, `completedCount`, `failedCount`, `tokensTotal`, `avgDurationMs`).

### Lacunas para Medir Evolução e Provar a Tese Pareto (Modelo Fraco + Harness vs Modelo Frontier)

1. **Sem histórico longitudinal entre rodadas (`bench-01 -> bench-N`):** cada relatório em `test/benchmarks/reports/` é isolado; não há scorecard comparativo de evolução por commit/versão do harness.
2. **Sem matriz `Modelo × Harness` nem métricas de Fronteira de Pareto:** `analyze.ts` agrupa apenas por `harness`, sem cruzar tiers de modelo (`cheap/weak` vs `workhorse` vs `frontier`) para calcular:
   - **Harness Uplift ($\Delta$):** $\text{Score}(M_{\text{small}} + \text{Lilka}) - \text{Score}(M_{\text{small}} + \text{Base})$
   - **Fechamento de Gap Frontier (%):** $\frac{\text{Score}(M_{\text{small}} + \text{Lilka}) - \text{Score}(M_{\text{small}} + \text{Base})}{\text{Score}(M_{\text{frontier}} + \text{Base}) - \text{Score}(M_{\text{small}} + \text{Base})}$
   - **Razão de Eficiência de Custo:** $\frac{\text{USD/Pass}(M_{\text{frontier}} + \text{Base})}{\text{USD/Pass}(M_{\text{small}} + \text{Lilka})}$
3. **Sem métrica de eficácia de rework e de qualidade de self-authoring:** não mede quantas rejeições de `quality_gate` efetivamente converteram `FAIL -> PASS`, nem distingue artefatos reutilizados em múltiplas tarefas (`reuse_rate_across_tasks`) de ferramentas descartáveis criadas para 1 tarefa.
4. **Falta separação entre Taxa Local por Tarefa e Integridade Cumulativa** no relatório stateful, e o [QueryAnalyticsDashboardUseCase](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/query-analytics-dashboard.use-case.ts) do app não expõe custo USD, cache hit, rework loops nem taxonomia de erro de tools.

---

## 4. Auditoria das Orientações sobre Hooks, Tools, Skills, MCPs e Lines

### Evidência Forense do Problema

No trace real [lilka-meta-h4-optimistic-locking-and-circuit-breaker-trace.json](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/reports/hard-bench-03/lilka-meta-h4-optimistic-locking-and-circuit-breaker-trace.json#L2314), o modelo criou:

- Uma tool `.agents/tools/verification/verify_concurrency_constraints.ts` com default hardcoded para `src/concurrency.ts`.
- Agentes `Implementer`, `CorrectnessReviewer` e `InvariantsReviewer` acoplados no `systemPrompt` ao arquivo `src/concurrency.ts` e a essa tool específica.

### O Que o Código Real do Lilka Diz vs o Que as Skills Ensinam Hoje

- **Fato arquitetural verificado no runtime ([discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts#L225-L227)):**
  > *"MCP tools are regular tools in this catalog; they are routed by name at execution time and never get a separate proxy family."*
  Ou seja, **para o agente chamador não há diferença prática entre chamar uma tool de MCP e uma tool de `.agents/tools/`** — ele decide chamar ou não pela descrição e schema.
- **Lacuna nas skills de produção:**
  1. [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) (única skill core instalada automaticamente em todo Lilka via [core-skills.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/core-skills.seed.ts)) menciona `.agents/tools/` apenas de passagem na Seção 1 e **não possui nenhum critério de decisão** entre Teste/Shell, Hook, Project Tool, MCP, Skill, Command e Line.
  2. [.agents/skills/lilka-harness-engineer/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/SKILL.md) e [.agents/skills/lilka-agent-agency-architect/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-agent-agency-architect/SKILL.md) explicam o *como configurar* (ordem de chamadas), mas não o *quando escolher cada primitiva* nem seus anti-padrões.
  3. [test/benchmarks/skills/lilka-meta/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/skills/lilka-meta/SKILL.md#L17-L33) induz o anti-padrão ao instruir *"Encode the request's mechanical constraints as a small project tool or hook derived from the current request"* e dar exemplo de `verify_request_constraints` por pedido, em vez de exigir a distinção entre teste de unidade/integração, hook não-contornável e tool reutilizável de repositório.
  4. [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts) delega corretamente procedimentos para a skill `Lilka Harness Engineer` — portanto, melhorar essa skill propaga automaticamente para todos os projetos do Lilka.
