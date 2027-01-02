# Profile — Harness Benchmark & Lilka CLI (`harness-benchmark`)

> Documento vivo de descoberta e consolidação de insumos para montar o plano de benchmark do Lilka (comparado a DSH, Claude Code, Cursor CLI e ablações internas) e o plano de entrega do Lilka CLI.
>
> **Última atualização:** 2026-12-21  
> **Escopo:** Definição metodológica, evidências verificadas no código, mensuração do Lilka CLI, vieses/controles, suites candidatas, pendências e decisões abertas.

---

## 1. Objetivo e Hipótese Central

- **Objetivo:** Medir objetivamente se o diferencial arquitetural do Lilka — permitir que o agente construa e evolua seu próprio harness (tools em `.agents/tools/`, hooks em `.agents/hooks/`, skills, agentes especializados e Lines/workflows com `quality_gate` e paralelismo) — produz resultados superiores a harnesses de mercado (**DSH / DeepSeek Harness**, **Claude Code**, **Cursor CLI**) sob o **mesmo modelo base**.
- **Hipótese principal (H1 — Amortização & Meta-Harness):** Em tarefas longas, multi-restrição ou sequenciais no mesmo repositório, um agente equipado com skills de operação do Lilka (`Lilka-Meta`) supera loops single-agent e harnesses concorrentes em taxa de aprovação (`pass@1`), aderência a invariantes e custo amortizado nas tarefas $t = 2 \dots N$.
- **Contra-hipótese esperada (H0 — Custo de Setup em One-Shot):** Em benchmarks curtos de tarefa única e container descartável (cold-start), o custo em turnos/tokens de criar tools e Lines pode não se pagar; nesse cenário, a competitividade do Lilka depende principalmente de **descoberta progressiva**, **Code Mode (`execute`)** e **baixo harness overhead** (`Lilka-Base`).
- **Critério de falsificação:** Se `Lilka-Meta` não superar `Lilka-Base` em qualidade ou custo amortizado na Camada 2/3, ou se tools/hooks criados pelo agente raramente forem invocados, a hipótese de self-authoring precisará ser revisada (ajuste de skills, ergonomia de runtime ou recorte de casos de uso).

---

## 2. Estado Atual Verificado no Repositório

### 2.1 Concluído nesta etapa — Remoção do gate de trust em `.agents/tools`

O bloqueio que impedia o carregamento de tools/packs em `.agents/tools/` em projetos sem `harnessSharingEnabled` / `harnessAdoptionStatus: 'adopted'` foi removido e validado:

- `src/server/lilka/tools/application/services/dotagents-tool-files.service.ts` — removidos checks de `isProjectDotAgentsSourceTrusted`, fallbacks `trusted: false`, `projectTrustState()` e escrita em `.trusted-digests.json`; `readPack` e `readTool` agora importam diretamente de `.agents/tools/`.
- `src/server/lilka/tools/application/services/dotagents-tool-loader.service.ts` — removido early-return `item.definition?.trusted === false`; mantido o filtro `PRIVILEGED_PROJECT_TOOL_CAPABILITIES` em `wrapInProcess`.
- `src/server/lilka/tools/application/services/capability-catalog.service.ts` — removido branch morto `PROJECT_DOTAGENTS_TOOL_UNTRUSTED`; tools de projeto projetam `PROJECT_DOTAGENTS_TOOL_AVAILABLE`.
- `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts` — comentário atualizado; `.agents/tools/*.ts` carregam automaticamente sem exigir `ToolEntity` no banco.
- `src/server/shared/dotagents/dotagents-trust.ts` — removidos exports mortos exclusivos de tools (`StaticDotAgentsToolMeta`, `parseStaticDotAgentsToolMetadata`); preservados trust de `.agents/hooks/`, plugins nativos e `PRIVILEGED_PROJECT_TOOL_CAPABILITIES`.
- **Validação observada:** `602 pass, 0 fail` (71 arquivos em `tools/` e `hooks/`), `bun run typecheck` OK, `bun run lint` OK, `knip` OK.
- **Drift pré-existente notado (fora de escopo):** `test/integration/server/lilka/projects/create-project-dotagents-auto-import.integration.test.ts` tem 1 falha pré-existente esperando 6 agentes no `.agents/agents/` do próprio repo enquanto há 10 diretórios atualmente.

### 2.2 Prontidão arquitetural do backend Lilka para modo CLI

Verificado diretamente no código (`src/server/lilka`):

- **Zero dependência dura de Electron, Vite ou DOM:** `DesktopSafeStorageAdapter` cai automaticamente para `LocalAesSafeStorageAdapter` (AES-256-GCM em `<dataDir>/.local-secret-cache-key`, sem keychain do OS); `WorkBrowserHttpAdapter` degrada limpo (`bridge_unavailable`); `run_shell` usa `node:child_process.spawn` (não `bun-pty`).
- **Bundle enxuto existente:** `dist-lilka-runtime` sem Bun e sem o binário opcional do Copilot (`263–298 MiB`) pesa **~24 MiB** (`server/` 18.4 MiB + `node_modules/` 4.2 MiB + `native/` 1.16 MiB + `dotagents-sdk` 0.17 MiB).
- **Superfície programática reutilizável:** `ConversationGenerationRunService` (`start`/`subscribe`/`cancel`/`settlement`), `CreateTaskUseCase` + `ExecuteTaskUseCase` + `TaskLiveEventService` (Lines), `ExecutionTraceService` + `ExecutionTraceEntity` + `ExecutionModelCallEntity` + `TraceEventEntity` (telemetria completa), e `test/harnesses/lilka-server.harness.ts` (blueprint de boot isolado).
- **Cloud runner descartado para CLI local:** `src/server/apps/coding-agents/runner/` está acoplado a Postgres (`pg_advisory_xact_lock`), BullMQ/Redis e billing cloud; o CLI deve rodar sobre `src/server/lilka` (`AppModule`).

---

## 3. Vieses de Teste, Confundidores e Controles Metodológicos

| Risco / Viés | Como distorce o resultado | Controle obrigatório |
| --- | --- | --- |
| **Prompt leakage (viés pró-Lilka)** | Passar nas skills dicas específicas das tarefas/repos do benchmark que outros harnesses não recebem. | Skills do Lilka devem ensinar **apenas primitives do harness** (como criar tools/hooks/Lines), nunca hints do domínio do benchmark. |
| **Modelo diferente entre harnesses** | Comparar Claude Code (Anthropic) vs Cursor (roteamento proprietário) vs Lilka (outro modelo) mede o LLM, não o harness. | Fixar o **mesmo snapshot de modelo**, mesma temperatura e mesmo teto de custo/tempo (ex.: Claude via API Anthropic para Lilka, DSH e Claude Code; repetir com DeepSeek/OpenAI em Lilka vs DSH). Tratar Cursor com ressalva explícita se houver roteamento fechado. |
| **Hooks padrão de background no Lilka** | `ProjectHookDefaultsService` (`project-hook-defaults.service.ts:62-254`) ativa por padrão titler, improvement manager e extração de memória em `session_end` / erro — queimando tokens extras e gerando race no shutdown. | Adicionar flag `--no-hooks` / `LILKA_DISABLE_DEFAULT_HOOKS=true` para runs de benchmark (mantendo ativos apenas hooks explicitamente criados pelo agente/config do experimento). |
| **Tools inacessíveis no discovery (`work_browser_*`)** | `ProjectLilkagentSeedService` (`:62,88`) concede `work_browser_*` mesmo em headless, poluindo o catálogo de discovery e induzindo chamadas falhas. | Omitir permissões `work_browser_*` quando `!workBrowser.isAvailable()` ou em modo CLI headless. |
| **Viés de tarefa descartável (contra-Lilka)** | Avaliar apenas tarefas one-shot em container efêmero penaliza o investimento de setup do meta-harness sem dar chance de amortização. | Separar resultados em **3 camadas** (one-shot, sequência stateful no mesmo repo e multi-restrição) em vez de um score único. |
| **Variância estocástica de agentes** | Uma única rodada por tarefa gera ruído alto e falsos vencedores. | Rodar $k \ge 3$ repetições por tarefa (`pass@1` médio + `pass^k` de consistência) com mesma seed/ambiente limpo. |
| **Contabilização injusta de tokens (cache)** | Comparar tokens brutos ignora prompt caching (Claude Code e DSH dependem fortemente de cache hit). | Registrar `input_tokens`, `cache_read_tokens`, `cache_write_tokens`, `output_tokens` e **USD efetivo** pela tabela real da API. |
| **Ambiente de shell diferente no container** | `run_shell` usa `${process.env.SHELL || '/bin/sh'} -lc`; em Debian/Ubuntu `/bin/sh` é `dash`, quebrando comandos bash (`[[`, `source`, arrays) que funcionam no Claude Code. | Fixar `SHELL=/bin/bash` no ambiente do container e documentar o mesmo shell para todos os harnesses. |
| **Confinamento de filesystem** | `file_read`/`file_write` do Lilka restringem caminhos ao `projectRoot`; tarefas de sysadmin (Terminal-Bench) editam `/etc`, `/tmp`, `/usr/local`. | Medir impacto (agente usar `run_shell` vs flag `--unrestricted-fs` para benchmarks de sistema operacional). |
| **Hot-reload mid-turn de `.agents/tools/`** | `ToolSetBuilderAdapter.buildToolSet` (`tool-set-builder.adapter.ts:365-391`) carrega `.agents/tools/` uma vez no início do turno; uma tool criada no meio de um turno só fica visível no próximo turno, subagent ou Station. | Decidir antes do benchmark: implementar refresh dinâmico mid-turn em `DiscoveryToolSetBuilder` OU orientar via skill o uso de subagent/Station após criação de tool (e registrar essa escolha explicitamente). |

---

## 4. Matriz de Ablação e Harnesses Comparados

Para provar **causalidade** (não apenas correlação), o experimento compara 3 variantes internas do Lilka contra os baselines externos no mesmo container e com o mesmo modelo:

| Variante | Configuração | O que isola |
| --- | --- | --- |
| **`Lilka-Base`** | Agente único (`lilkagent`), tools padrão, discovery + Code Mode (`execute`), sem skills de self-authoring e sem criação de Lines/tools. | Competitividade do loop base e *harness overhead* do Lilka. |
| **`Lilka-Meta`** | `Lilka-Base` + skills operacionais do Lilka (`lilka-harness-engineer`, `lilka-agent-agency-architect`, `lilka-workspace-manager`, `@dotagents/sdk`) com autonomia para criar `.agents/tools/`, hooks e Lines. | **Ganho causal real do self-authoring.** |
| **`Lilka-Line`** | Line declarada (ex.: Plan → Impl Paralela → `quality_gate` com `maxRetries: 2`) sem custo de o agente projetar a Line do zero. | Ganho de estrutura multi-estágio vs custo de meta-planejamento. |
| **`DSH`** (`@deepseek-ai/dsh`) | Harness modular open-source baseado em plugins (Cordis) com o mesmo modelo. | Baseline open-source de baixo overhead e alta modularidade. |
| **`Claude Code`** | Execução headless (`claude -p`) com o mesmo modelo Anthropic. | Baseline proprietário de referência em terminal. |
| **`Cursor CLI`** | Execução headless (`cursor-agent` / CLI) no mesmo container. | Baseline proprietário de produto ponta-a-ponta (com ressalva de modelo/contexto se não fixável 100%). |

---

## 5. Testes e Suites que Entram no Escopo (e o que Fica Fora)

### 5.1 Camada 1 — Padrão de Mercado One-Shot (via Harbor)
- **Infraestrutura:** [Harbor Framework](https://github.com/laude-institute/harbor) (Docker/sandboxes isolados, adaptadores prontos para Claude Code e Cursor, métricas padronizadas em ATIF).
- **Suites candidatas:**
  - **Terminal-Bench 2.0** (recorte estratificado inicial: 20–30 tarefas cobrindo debugging, build/compilação, automação CLI, ciência de dados e troubleshooting).
  - **SWE-bench Verified** (recorte estratificado inicial: 20–30 issues reais de repos GitHub com avaliação determinística por testes ocultos).
- **Papel no estudo:** Credibilidade externa + medir *harness overhead*, eficácia da descoberta progressiva e Code Mode a frio.

### 5.2 Camada 2 — Sequência Stateful Multi-Tarefa no Mesmo Repo (Core da Tese Lilka)
- **Formato:** 2 a 3 repositórios representativos (ex.: 1 fullstack TypeScript/NestJS+React, 1 Python backend/CLI, 1 Rust/Go ou monorepo real) com **sequência ordenada de 5 a 10 tarefas relacionadas** (features incrementais, bugfixes, refatorações, migrações).
- **Regra de persistência simétrica:** Entre a tarefa $t$ e $t+1$, o estado do workspace é preservado — cada harness mantém seu mecanismo nativo (`.agents/` no Lilka, `CLAUDE.md` no Claude Code, `.cursor/rules` no Cursor, plugins/estado no DSH).
- **Papel no estudo:** Medir a **curva de amortização** — se o tempo/custo investido pelo `Lilka-Meta` nas tarefas 1–2 criando tools/hooks/Lines se converte em maior acurácia e menor custo nas tarefas 3–10.

### 5.3 Camada 3 — Engenharia Multi-Restrição com Invariantes Rígidos
- **Formato:** 8 a 12 tarefas compostas onde a aprovação exige passar simultaneamente em múltiplos verificadores determinísticos (testes unitários + integração + contrato de schema/tRPC + typecheck + lint + regras de segurança/i18n + zero arquivos proibidos modificados).
- **Papel no estudo:** Testar diretamente o impacto de **`quality_gate`**, **branches paralelos em Lines** e **hooks `tool_calling_before` / `tool_calling_error`** na redução de regressões e falsos positivos de conclusão.

### 5.4 O que NÃO entra (ou entra apenas como smoke)
- Benchmarks puramente algorítmicos de função única (ex.: HumanEval, MBPP): quase não exercitam harness, tools, hooks ou workflows.
- Avaliações subjetivas sem oráculo determinístico ("LLM-as-a-judge" como métrica primária): usar juiz LLM apenas como diagnóstico secundário, nunca substituindo testes/verificadores executáveis.

---

## 6. Métricas e Telemetria

1. **Qualidade & Confiabilidade:**
   - `pass@1` (média sobre $k \ge 3$ runs) e `pass^k` (consistência em todas as $k$ tentativas).
   - Taxa de violações de invariantes (lint, typecheck, segurança, contrato).
   - Taxa de **falso positivo de conclusão** (agente reporta sucesso com verificador oculto falhando).
2. **Eficiência & Custo:**
   - Custo total em USD (com cálculo exato de cache read/write).
   - Tokens totais (`input`, `cached`, `output`, `reasoning`) e **harness overhead** (tokens de entrada no turno 1 antes da primeira tool call).
   - Wall-clock time (separando cold-boot do harness vs tempo efetivo de execução) e número de turnos/chamadas de modelo.
3. **Métricas Exclusivas de Meta-Harness (`Lilka-Meta`):**
   - Quantidade de artifacts criados (`tools`, `hooks`, `skills`, `agents`, `lines`).
   - **Taxa de utilização real:** % de artifacts criados que foram efetivamente invocados com sucesso.
   - **Self-Authoring ROI:** $\Delta \text{pass@1}$ e $\Delta \text{USD}$ de `Lilka-Meta` vs `Lilka-Base`.
   - **Curva de amortização (Camada 2):** taxa de acerto e custo médio por índice de tarefa $t = 1 \dots N$.
4. **Fonte no Lilka:** `ExecutionTraceEntity`, `ExecutionModelCallEntity` (`usage`, `phase`, `status`, timestamps), `TraceEventEntity` (tool calls, erros, `hook.action.<status>` via `HookLifecycleTraceWriter`), exportados sem o limite de 500 eventos de `ExecutionTraceService.exportEvents()`.

---

## 7. Mensuração de Esforço — Lilka CLI e Adaptador Harbor

Baseado na auditoria direta do código-fonte (`src/server/lilka`, `src/infrastructure/tooling`, `dist-lilka-runtime`):

### 7.1 Resumo por Tier

| Tier | Escopo | Esforço Estimado | Drift Arquitetural |
| --- | --- | --- | --- |
| **Tier 1 — MVP Headless Eval CLI** | `lilka run` / `lilka exec` (prompt ou `--line`), config de provider/modelo via env/flags, streaming `text`/`json`/`ndjson`, `--trace-out` completo (sem truncamento), `--no-hooks`, `--ephemeral`/`--data-dir`, `lilka bootstrap`, bundle enxuto (~24 MiB sem Copilot), exit codes limpos. | **4–6 dias úteis** (32–48h) | Muito baixo (entrypoint aditivo + 12 correções cirúrgicas) |
| **Tier 2 — Developer CLI Completo** | Subcomandos (`projects`, `agents`, `lines`, `models`, `skills`, `mcps`, `acps`, `serve`, `doctor`), modo daemon/attach (elimina cold boot), REPL/TUI interativo (`--continue`, Ctrl+C, prompts interativos), `CliAppModule` sem Fastify, empacotamento multi-arch (`linux-x64/arm64`, `darwin-arm64`). | **+8–12 dias úteis** (64–96h) | Baixo–Moderado |
| **Tier 3 — Adaptador Harbor / Docker** | Build CI Linux glibc (`harness-fs.node` + tarball CLI), `install-lilka.sh.j2` (Bun + tarball + `lilka bootstrap` + `SHELL=/bin/bash`), `BaseAgent` Python no Harbor + conversor `lilka-trace.json` → ATIF/métricas + smoke test. | **2–3 dias úteis** (16–24h) | Nenhum (camada externa) |

### 7.2 Detalhamento do Tier 1 (Caminho Crítico para Benchmarks)

| Fatia | Estimativa | Arquivos-chave |
| --- | --- | --- |
| Correções cirúrgicas no backend (12 itens na Seção 8) | 1,5–2,0 dias | `ai.port.ts`, `dotagents-script-runner.service.ts`, `provider.seed.ts`, `user-config.seed.ts`, `execution-trace.service.ts`, `project-workspace-policy.service.ts`, `git-workspace.helper.ts`, `harness-native-filesystem.ts`, `local-aes-safe-storage.helper.ts`, `project-hook-defaults.service.ts`, `project-lilkagent.seed.service.ts`, `dotagents-filesystem-tools.data.ts` |
| Core do CLI (`src/cli/main.ts`, `bootstrap.ts`, `CliProviderBootstrapService`, `run.ts`, `formatters.ts`) | 1,5–2,0 dias | Reutiliza `ConversationGenerationRunService`, `CreateTaskUseCase`, `ExecuteTaskUseCase`, `ExecutionTraceService` |
| Empacotamento slim (`build-cli-runtime.ts`) + `lilka bootstrap` (pre-warm para Docker) | 0,5–1,0 dia | Derivado de `src/infrastructure/tooling/build-desktop-runtime.ts` |
| Testes de integração CLI (com `startModelFixture`, temp workspace, `--trace-out`, `--no-hooks`, exit codes) | 0,5–1,0 dia | Reutiliza `test/fixtures/model-http` e `test/harnesses/temp-workspace` |

### 7.3 Dependências Nativas em Containers Linux

- **Exige base glibc** (`debian:bookworm-slim` / `ubuntu` / `oven/bun:1.4.2-debian`; Alpine/musl quebra `.node`/`.so` pré-compilados): `sqlite3`, `sqlite-vec` (`vec0.so` — falha fatal no boot em `sqlite-vec.service.ts:26-63`) e `harness-fs.node` (Rust N-API — fail-closed no boot em `history-capture-credential.service.ts:11-18`).
- **Não bloqueantes / opcionais em headless:** `bun-pty` (lazy, `run_shell` usa `child_process.spawn`), `@github/copilot-sdk` (lazy, omitir economiza 263–298 MiB), `memory-sandbox` (lazy, só em validação de scripts de skill; requer kernel Linux ≥ 6.2 Landlock), `pdfjs-dist` (lazy), `@napi-rs/canvas` (dev-only).
- **Empacotamento recomendado:** tarball runtime (`bin/lilka` + `server/cli.js` + `native/` + `node_modules/` + `dotagents-sdk/`), evitando limitações atuais de `bun build --compile` com native addons e imports dinâmicos de `.agents/tools/*.ts`.

---

## 8. Pendências e Bloqueios Técnicos (Inventário Completo)

### P0 — Bloqueadores para CLI Headless e Benchmark Justo
1. **`AiPort` ignora `baseUrl` para provedores não-OpenAI** (`src/server/shared/modules/ai/ai.port.ts:221-303`) — quebra roteamento por proxy/LiteLLM para Anthropic, Google, DeepSeek, Groq, Mistral, OpenRouter.
2. **Bootstrap zero-GUI de providers via env/flags** (`src/server/lilka/providers/outbound/seed/user-config.seed.ts:24-27`) — hoje `${VAR}` só lê `~/.agents/.env`, nunca `process.env`; falta `CliProviderBootstrapService` + suporte a `modelOverride` em `generate-conversation-stream.use-case.ts:769` / `agent-execution-sequence.ts:13-19` mesmo com `executionSequence` vazio.
3. **`DotAgentsScriptRunnerService` invoca `'bun'` cru do `PATH`** (`src/server/lilka/tools/application/services/dotagents-script-runner.service.ts:273`) — deve usar `process.execPath` (com `BUN_BE_BUN=1` se compilado).
4. **Hooks padrão de `session_end` / erro queimam tokens no benchmark** (`src/server/lilka/hooks/domain/services/project-hook-defaults.service.ts:43-254`) — criar flag `--no-hooks` / `LILKA_DISABLE_DEFAULT_HOOKS=true`.
5. **Truncamento de trace em 500 eventos** (`src/server/lilka/messages/journal/application/services/execution-trace.service.ts:728`) — adicionar exportação paginada/ilimitada + agregação de tokens/custo de `ExecutionModelCallEntity`.
6. **Seeds de rede no boot** (`src/server/lilka/providers/outbound/seed/provider.seed.ts:25-33`, `model-capability.seed.ts:138`) — adicionar gate `LILKA_DISABLE_BACKGROUND_MODEL_SYNC=true` para não disparar HTTP para OpenRouter (timeout 15s) em containers/CLI.
7. **Política de workspace em containers** (`src/server/lilka/projects/domain/services/project-workspace-policy.service.ts:24-45`, `src/server/shared/helpers/git-workspace.helper.ts:55-57,135-153`) — rejeita `$HOME` (`WORKDIR /root`), rejeita subdiretórios git e lança erro se `git` não estiver instalado (`ENOENT`).
8. **Isolamento de paths e shutdown limpo:**
   - `DEFAULT_KEY_PATH` resolvido no import em `local-aes-safe-storage.helper.ts:13` → tornar lazy.
   - `join(homedir(), '.agents')` hardcoded em `dotagents-filesystem-tools.data.ts:57` → respeitar `LILKA_AGENTS_HOME`.
   - `harness-native-filesystem.ts:31-36` → adicionar override `LILKA_HARNESS_FS_PATH`.
   - `.unref?.()` nos intervals de `ConversationGenerationRunService:236`, `TaskLiveEventService:29`, `TaskExecutionRecoveryService:36`.
   - Auto-recusa/cancelamento de `AcpUserPromptCoordinator.waitForResponse()` em modo headless.
   - Omitir `work_browser_*` em `project-lilkagent.seed.service.ts:62,88` quando headless.

### P1 — Habilitadores Diretos da Tese `Lilka-Meta`
9. **Recarga mid-turn de `.agents/tools/`:** hoje `ToolSetBuilderAdapter.buildToolSet` (`tool-set-builder.adapter.ts:365-391`) faz snapshot no início do turno; uma tool criada no meio do turno só fica acessível na próxima mensagem, subagent ou Station. Avaliar implementar refresh dinâmico em `DiscoveryToolSetBuilder` para suportar criação + uso imediato no mesmo turno.
10. **Política de `.agents/hooks/` no `Lilka-Meta`:** o gate de trust foi removido apenas de `.agents/tools/`. Se `Lilka-Meta` criar hooks autonomamente em `.agents/hooks/`, `DotAgentsHookLoaderService` ainda bloqueará se o projeto não estiver `adopted`/trusted — definir se o CLI/runner adota o projeto ou se `.agents/hooks/` segue a mesma política.
11. **Curadoria do pacote de skills de `Lilka-Meta`:** revisar e consolidar o conjunto exato de skills operacionais (sem *prompt leakage*) que ensina o agente **quando vale** e **quando NÃO vale** criar custom tools, hooks ou Lines (evitando over-engineering em tarefas simples).

### P2 — Infraestrutura de Execução e Comparação
12. **Build cross-platform Linux (`harness-fs.node` + `build-cli-runtime.ts`)** para glibc `x64` e `arm64`, com passo de pre-warm (`lilka bootstrap`) para reduzir cold start em containers.
13. **Adaptadores de benchmark:**
    - Adaptador Harbor para **Lilka CLI** (`BaseAgent` + conversor trace → ATIF/custo).
    - Adaptador Harbor para **DSH** (`@deepseek-ai/dsh`), caso não exista nativamente no Harbor.
    - Validação de paridade de versões/flags para **Claude Code** e **Cursor CLI** no Harbor.
14. **Desacoplamento opcional de `HttpAdapterHost` (Tier 2):** 6 controllers (`recording-upload`, `knowledge-upload`, `chat-attachment`, `workspace-asset`, `audio-prompt`, `harness-history-file`) exigem Fastify; para Tier 1 basta `CreateNestAppHelper.create(AppModule)` + `app.init()` (sem `listen`) + `runDeferredBootstrap()`, deixando `CliAppModule` puro para Tier 2.

---

## 9. Decisões Registradas e Parâmetros em Aberto

### Decisões Fechadas (2026-12-21) → incorporadas em [plan.md](./plan.md)

1. **Escopo do CLI:** incluir **todos os tiers** (Tier 1 MVP Headless, Tier 2 Developer CLI completo e Tier 3 Harbor/Docker Adapter), sequenciados para liberar benchmarks logo após o Tier 1.
2. **Hot-reload mid-turn de `.agents/tools/`:** aprovado — implementar refresh dinâmico em `DiscoveryToolSetBuilder` + invalidação de cache de validação Ajv para criação e uso no mesmo turno.
3. **Política sem bloqueio para `.agents/hooks/`:** aprovada — remover o gate de trust de `.agents/hooks/` seguindo a mesma política de `.agents/tools/` (mantendo `PRIVILEGED_PROJECT_TOOL_CAPABILITIES`, bloqueio de `.agents/.env` e trust de plugins nativos).

### Parâmetros Configuráveis (definir antes da execução paga da Fase 3 em `benchmarks/config.yaml`)

1. **Modelos e teto de orçamento por rodada:** qual(is) snapshot(s) fixos usar (ex.: Claude via Anthropic API para Lilka vs DSH vs Claude Code, e/ou DeepSeek para Lilka vs DSH) e qual teto USD por bateria.
2. **Baselines da v1:** confirmar se Cursor CLI entra na primeira bateria (com reporte separado de produto ponta-a-ponta caso haja assimetria de modelo).
3. **Repositórios da Camada 2 (stateful multi-tarefa):** selecionar os 2–3 repos externos open-source limpos com sequências reais de 5–10 PRs/issues (evitando viés de contaminação do próprio repo `lilka`).
4. **Infraestrutura de execução do Harbor:** Docker local vs sandboxes cloud (Daytona/Modal) para paralelismo.
