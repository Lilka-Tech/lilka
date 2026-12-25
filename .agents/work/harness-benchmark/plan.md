# Plano de Execução — Lilka CLI (Tiers 1–3), Meta-Harness Hot-Reload & Benchmark de Harnesses (`harness-benchmark`)

> **Origem:** consolidado a partir de [profile.md](./profile.md).  
> **Decisões fechadas:** incluir todos os tiers do CLI (Tier 1 Headless, Tier 2 Developer CLI, Tier 3 Harbor/Docker), implementar hot-reload mid-turn de `.agents/tools/` e remover o gate de trust de `.agents/hooks/` (mesma política sem bloqueio aplicada a `.agents/tools/`).

---

## 1. Mapa de Fases e Dependências

```mermaid
flowchart LR
    F0["Fase 0: Meta-Harness<br/>(Hooks sem trust + Hot-reload Tools)"]
    F1["Fase 1: Backend Headless<br/>(12 correções cirúrgicas)"]
    F2["Fase 2: Tier 1 MVP CLI<br/>(lilka run / bootstrap / trace)"]
    F3["Fase 3: Tier 3 Harbor & Benchmarks<br/>(Linux runtime + Camadas 1/2/3)"]
    F4["Fase 4: Tier 2 Developer CLI<br/>(Subcomandos + Daemon + REPL/TUI)"]

    F0 --> F2
    F1 --> F2
    F2 --> F3
    F2 --> F4
```

| Fase | Escopo Principal | Esforço Estimado | Pré-requisitos |
| --- | --- | --- | --- |
| **Fase 0** | Remover trust gate de `.agents/hooks/` + hot-reload mid-turn de `.agents/tools/` | 1,5–2,0 dias | Concluído: trust gate de `.agents/tools/` já removido |
| **Fase 1** | 12 correções cirúrgicas no backend para execução headless/container justa | 1,5–2,0 dias | Nenhum (pode rodar em paralelo à Fase 0) |
| **Fase 2** | **Tier 1** — MVP Headless Eval CLI (`lilka run`, `lilka bootstrap`, bundle ~24 MiB) | 2,5–3,5 dias | Fases 0 e 1 |
| **Fase 3** | **Tier 3** — Build Linux + Adaptador Harbor + Execução das 3 Camadas de Benchmark | 4,0–6,0 dias | Fase 2 (pode rodar em paralelo à Fase 4) |
| **Fase 4** | **Tier 2** — Developer CLI completo (`CliAppModule`, daemon, subcomandos, REPL/TUI, release CI) | 8,0–12,0 dias | Fase 2 |

**Estimativa total sequencial:** ~17,5–25,5 dias úteis (~13,5–19,5 dias se Fases 0+1 e Fases 3+4 rodarem em paralelo).  
**Marco crítico para primeiros números de benchmark:** conclusão das **Fases 0 → 1 → 2 → 3 (~9,5–13,5 dias)**.

---

## 2. Fase 0 — Desbloqueio Completo de Meta-Harness (`.agents/hooks/` + Hot-Reload Mid-Turn)

**Objetivo:** garantir que `Lilka-Meta` consiga criar tools em `.agents/tools/` e hooks em `.agents/hooks/` e utilizá-los **imediatamente no mesmo turno/sessão**, sem bloqueio de trust ou restart.

### 0.1 Política sem bloqueio para `.agents/hooks/`
- **Arquivos alvo:**
  - `src/server/lilka/hooks/application/services/dotagents-hook-loader.service.ts` (linhas 911, 954, 1041–1080, 1143–1169)
  - `src/server/shared/dotagents/dotagents-trust.ts` (limpeza de código morto após remoção em hooks; preservar `PRIVILEGED_PROJECT_TOOL_CAPABILITIES` e não alterar trust de native plugins em `native-plugin.service.ts`)
  - `test/unit/server/lilka/modules/tools/harness-security-boundaries.test.ts`
  - `test/integration/server/lilka/projects/create-project-dotagents-auto-import.integration.test.ts`
- **Mudanças:**
  1. Remover checagens de `isProjectDotAgentsSourceTrusted`, `parseStaticDotAgentsHookMetadata`, `projectTrustState()` e fallbacks `trusted: false` em `readHook`, `readHookPack`, `loadRuntimePacks` e `loadRuntimeCatalog`.
  2. Confirmar que `loadRuntimeCatalog(projectId)` (`dotagents-hook-loader.service.ts:837`) recarrega hooks recém-escritos em `.agents/hooks/<event>/<slug>.ts` no evento seguinte do ciclo de vida (`tool_calling_before`, `tool_calling_after`, `tool_calling_error`, `session_end`) via `importDotAgentsModule` (cache-busting por inode/mtime/size).
  3. Se `isProjectDotAgentsSourceTrusted` / `recordTrustedDotAgentsDigest` / `parseStaticDotAgentsHookMetadata` não tiverem outros callers em `src/`, removê-los de `dotagents-trust.ts` (mantendo `knip` verde).
  4. Manter intactas as barreiras de segurança não relacionadas a trust de projeto: bloqueio de `.agents/.env`, escape de symlink em memórias, isolamento de processos em background, trust de plugins nativos e `PRIVILEGED_PROJECT_TOOL_CAPABILITIES`.
- **Critério de aceite:** teste unitário + integração provando que escrever `.agents/hooks/tool_calling_before/guard_demo.ts` em um projeto com `harnessSharingEnabled: false` e `harnessAdoptionStatus: 'not_checked'` faz o hook carregar e executar no próximo evento sem erro nem aprovação manual.

### 0.2 Hot-reload mid-turn de `.agents/tools/`
- **Problema atual verificado:** `ToolSetBuilderAdapter.buildToolSet()` (`src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts:365-405`) carrega `projectDotAgentsTools` uma única vez antes do stream; `DiscoveryToolSetBuilder.build()` (`src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts:59-189`) captura `proxiedNames`, `codeModeNames` e `discoveryContext.customTools` estaticamente.
- **Arquivos alvo:**
  - `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts`
  - `src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts`
  - `src/server/lilka/tools/domain/services/tool-discovery.service.ts`
  - `src/server/lilka/tools/application/services/dotagents-tool-loader.service.ts`
- **Design técnico:**
  1. Adicionar callback opcional `resolveProjectTools?: () => Promise<Map<string, ToolDefinition>>` em `DiscoveryToolSetBuildOptions`, injetado por `ToolSetBuilderAdapter` quando `options.projectId` existir.
  2. Implementar cache leve com fingerprint de diretório (`readdir` + `stat` de `mtimeMs`/`size` em `{projectRoot}/.agents/tools/`) em `DotAgentsToolLoaderService` (ou no closure do adapter) para custo ~sub-milissegundo quando nada mudou e recarga completa apenas em criação/edição/remoção.
  3. Em `DiscoveryToolSetBuilder`, criar `refreshDynamicTools()` chamado antes de `search_tools`, `execute_tool` e `dispatchCodeMode` (e no lookup de `toModelOutput`):
     - Atualiza `discoveryContext.customTools` preservando `customDefinitions` de banco e aplicando os overrides atuais de `.agents/tools/`.
     - Atualiza dinamicamente o conjunto de nomes permitidos para `search_tools`, `execute_tool` e `codeModeNames` (respeitando `curationAllowed`, `CODE_MODE_BLOCKED_TOOL_NAMES` e `isStreamInterceptedToolName`).
     - Tools novas com `directExpose: true` criadas mid-turn entram imediatamente via `search_tools` / `execute_tool` / `execute` e passam a ser expostas diretamente no próximo turno.
  4. Em `ToolDiscoveryService`, invalidar entradas obsoletas de `validatorCache` (chaveando por nome + digest do `parametersSchema`) para que edições no schema Zod de uma tool mid-turn validem contra o schema novo.
- **Critério de aceite:** teste automatizado simulando um único `ToolSet` já construído onde: (a) `search_tools` não encontra `my_dynamic_tool`; (b) o teste grava `.agents/tools/custom/my_dynamic_tool.ts` no disco; (c) no **mesmo** `ToolSet`, `search_tools`, `execute_tool` e `execute` (Code Mode) encontram e executam `my_dynamic_tool`; (d) editar o arquivo e alterar o schema Zod reflete imediatamente na chamada seguinte; (e) deletar o arquivo remove a tool do catálogo.

### 0.3 Higiene de testes pré-existentes
- Corrigir ou estabilizar o teste driftado em `test/integration/server/lilka/projects/create-project-dotagents-auto-import.integration.test.ts` (expectativa hardcoded de 6 agentes no `.agents/agents/` do próprio repo vs contagem dinâmica real) para manter a suíte de integração 100% confiável.

---

## 3. Fase 1 — Correções Cirúrgicas do Backend para Modo Headless & Containers

**Objetivo:** eliminar todos os 12 bloqueadores/confundidores identificados na auditoria do backend sem quebrar o desktop app.

| # | Tarefa | Arquivo(s) | Critério de Aceite |
| --- | --- | --- | --- |
| 1.1 | Encaminhar `baseURL` para todos os provedores suportados pelo AI SDK | `src/server/shared/modules/ai/ai.port.ts:221-303` | `createAnthropic`, `createGoogleGenerativeAI`, `createDeepSeek`, `createGroq`, `createMistral`, `createCohere`, `createXai`, `createOpenRouter`, `createTogetherAI`, `createFireworks`, `createCerebras`, `createPerplexity`, `createHuggingFace` recebem `baseURL` quando definido; teste unitário cobre proxy customizado. |
| 1.2 | Substituir `'bun'` hardcoded por `process.execPath` | `src/server/lilka/tools/application/services/dotagents-script-runner.service.ts:273` | Execução de tools `sandbox` funciona mesmo sem `bun` no `PATH` (incluindo `BUN_BE_BUN=1` quando binário compilado). |
| 1.3 | Gate para sync de modelos em background no boot | `src/server/lilka/providers/outbound/seed/provider.seed.ts:25-33` | `LILKA_DISABLE_BACKGROUND_MODEL_SYNC=true` impede chamadas HTTP a OpenRouter/provedores locais durante boot do CLI. |
| 1.4 | Fallback de `${VAR}` para `process.env` no `UserConfigSeed` | `src/server/lilka/providers/outbound/seed/user-config.seed.ts:24-27` | `${ANTHROPIC_API_KEY}` etc. resolvem de `process.env` quando ausentes em `~/.agents/.env`. |
| 1.5 | Override explícito de modelo por execução | `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:769`, `agent-execution-sequence.ts:13-19` | `modelOverride` funciona mesmo quando o agente tem `executionSequence` vazio. |
| 1.6 | Eliminar resolução eager/hardcoded de paths | `src/server/lilka/secrets/outbound/adapters/local-aes-safe-storage.helper.ts:13`, `src/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data.ts:57` | `DEFAULT_KEY_PATH` resolvido lazily; tools de filesystem respeitam `LILKA_AGENTS_HOME`. |
| 1.7 | Override de caminho para `harness-fs.node` | `src/server/lilka/harness/domain/services/harness-native-filesystem.ts:31-36` | `LILKA_HARNESS_FS_PATH` verificado antes dos caminhos relativos ao executável. |
| 1.8 | Política de workspace compatível com containers | `src/server/lilka/projects/domain/services/project-workspace-policy.service.ts:24-45`, `src/server/shared/helpers/git-workspace.helper.ts:55-57,135-153` | `git` ausente (`ENOENT`) cai para `PlainFolder`; modo CLI permite `WORKDIR /root` (`$HOME`) e subdiretórios git quando solicitado explicitamente. |
| 1.9 | Supressão de hooks default e `work_browser_*` em headless | `src/server/lilka/hooks/domain/services/project-hook-defaults.service.ts:43-254`, `src/server/lilka/agents/application/services/project-lilkagent.seed.service.ts:62,88` | `LILKA_DISABLE_DEFAULT_HOOKS=true` desabilita titler/improvement/memory default sem bloquear hooks criados em `.agents/hooks/`; `work_browser_*` omitido quando bridge indisponível. |
| 1.10 | Exportação completa (ilimitada) de trace + rollup de custo/tokens | `src/server/lilka/messages/journal/application/services/execution-trace.service.ts:713-789` | Novo método `exportFullExecution(traceId)` sem teto de 500 eventos, agregando `inputTokens`, `cachedInputTokens`, `outputTokens`, `reasoningTokens`, `totalModelCalls`, `toolCallCount`, `hookMutations` e duração. |
| 1.11 | Shutdown determinístico e não-bloqueante em headless | `conversation-generation-run.service.ts:236`, `task-live-event.service.ts:29`, `task-execution-recovery.service.ts:36`, `acp-user-prompt-coordinator.service.ts:31-58` | `.unref?.()` nos 3 intervals; modo headless auto-declina prompts interativos de ACP em vez de travar. |
| 1.12 | Ergonomia de shell e filesystem em benchmarks Linux | `dotagents-shell-tools.data.ts:88-89`, `dotagents-filesystem-tools.data.ts:58-87` | Preferir `/bin/bash` quando disponível se `SHELL` não estiver definido; flag opt-in `LILKA_CLI_UNRESTRICTED_FS=true` para tarefas sysadmin (Terminal-Bench) fora de `projectRoot`. |

---

## 4. Fase 2 — Tier 1: MVP Headless Eval CLI (`lilka run` / `lilka exec` / `lilka bootstrap`)

**Objetivo:** entregar um CLI enxuto, determinístico e empacotável para automação e benchmarks.

### 4.1 Superfície de Comandos
- `lilka run [prompt]` (alias `lilka exec`):
  - Entrada: argumento posicional, `--prompt-file <path>`, ou stdin (`-`).
  - Alvo: `--cwd <dir>` (default `process.cwd()`), `--agent <slug|id>` (default `lilkagent`), `--line <slug|id>` (executa via `CreateTaskUseCase({ autoStart: false })` + `ExecuteTaskUseCase` + `TaskLiveEventService`).
  - Modelo/Provider: `--provider <id>`, `--model <name>`, `--base-url <url>`, `--api-key-env <VAR>` (com auto-detecção de `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` + `*_BASE_URL`).
  - Isolamento & Controle: `--data-dir <path>`, `--ephemeral`, `--agents-home <path>`, `--no-hooks`, `--unrestricted-fs`, `--max-steps <N>`, `--timeout <ms>`, `--skills-dir <path>` (permite montar skills de experimento de forma controlada).
  - Saída & Telemetria: `--output <text|json|ndjson>` (stdout limpo; logs internos em stderr ou `--quiet`), `--trace-out <path>` (grava JSON completo de trace + métricas agregadas + inventário de artifacts criados em `.agents/`).
  - Códigos de saída padronizados: `0` sucesso, `1` falha de execução/modelo/tool, `2` erro de argumento/config, `124` timeout, `130` SIGINT/SIGTERM.
- `lilka bootstrap`:
  - Executa inicialização de schema SQLite, `DotAgentsScriptToolsSeed`, compilação/sync de metadados de tools e fecha limpo — projetado para **pre-warm em `Dockerfile`** (eliminando o cold-start de 1ª execução em cada container Harbor).

### 4.2 Estrutura de Arquivos Net-New
- `src/cli/main.ts` — parser leve (`node:util` `parseArgs`), aplicação de env vars de isolamento **antes** do dynamic import de `AppModule`, handlers de `SIGINT`/`SIGTERM`.
- `src/cli/bootstrap.ts` — `CreateNestAppHelper.create(AppModule, { cors: false })` + `app.init()` + `LilkaBootstrapOrchestrator.runDeferredBootstrap()`, teardown determinístico (`app.close()`, flush de `HookLifecycleTraceWriter`, WAL checkpoint).
- `src/cli/services/cli-provider-bootstrap.service.ts` — upsert de `ProviderEntity` + `ModelEntity` a partir de flags/env vars.
- `src/cli/commands/run.ts` — orquestração de chat (`ConversationGenerationRunService`) e Line (`ExecuteTaskUseCase`), timeout e coleta de diff de `.agents/` (para métricas de self-authoring).
- `src/cli/commands/bootstrap.ts` — pre-warm explícito.
- `src/cli/output/formatters.ts` — renderizadores `text`, `json`, `ndjson` e escritor de `--trace-out`.
- `src/infrastructure/tooling/build-cli-runtime.ts` — baseado em `build-desktop-runtime.ts`, gera `dist-lilka-cli/` (~24 MiB sem Bun e sem Copilot: `bin/lilka`, `server/cli.js`, `native/`, `node_modules/`, `dotagents-sdk/`).
- `package.json` — scripts `build:cli-runtime`, `cli` (dev via `bun src/cli/main.ts`), `test:cli`.

### 4.3 Validação da Fase 2
- Suíte `test/integration/cli/` usando `startModelFixture` (zero rede externa):
  1. Execução de prompt único (`--output json`, `--trace-out`, `--ephemeral`, `--no-hooks`) validando tokens, tool calls e exit code `0`.
  2. Execução de `--line` multi-station com `quality_gate` validando progresso NDJSON e encerramento limpo.
  3. Teste E2E de **self-authoring mid-turn**: modelo fixture escreve `.agents/tools/bench/calc.ts` e `.agents/hooks/tool_calling_before/audit.ts` e executa a tool no mesmo turno via `execute_tool` + `execute` (Code Mode), verificando o registro de ambos no `--trace-out`.
  4. Teste de erro/timeout/SIGINT verificando exit codes `1`, `124`, `130` e ausência de processos pendurados.

---

## 5. Fase 3 — Tier 3: Build Linux, Adaptador Harbor e Execução dos Benchmarks

**Objetivo:** rodar a comparação apples-to-apples nas 3 camadas descritas em [profile.md](./profile.md) com telemetria auditável e reprodutível.

### 5.1 Build Linux & Camada Container
- **CI / Build nativo Linux glibc (`x64` e `arm64`):**
  - Workflow GitHub Actions (ou script Docker buildx `debian:bookworm-slim`) compilando `harness-fs.node` em Rust + rodando `bun run build:cli-runtime` → publica artefatos `lilka-cli-linux-x64.tar.gz` e `lilka-cli-linux-arm64.tar.gz`.
- **Template de instalação Harbor (`benchmarks/harbor/install-lilka.sh.j2`):**
  - Garante `bun` instalado + descompacta `lilka-cli-linux-<arch>.tar.gz` em `/opt/lilka-cli`.
  - Configura `SHELL=/bin/bash`, `LILKA_DISABLE_BACKGROUND_MODEL_SYNC=true`, `LILKA_DISABLE_DEFAULT_HOOKS=true`.
  - Executa `/opt/lilka-cli/bin/lilka bootstrap --data-dir /opt/lilka-data --agents-home /opt/lilka-agents` durante `setup()` da imagem para pre-warm.

### 5.2 Adaptadores de Harness no Harbor
- **`benchmarks/harbor/lilka_agent.py`:** subclasse de `harbor.agents.base.BaseAgent` suportando 3 modos configuráveis por `--agent-kwarg mode=base|meta|line`:
  - `mode=base` (`Lilka-Base`): agente único sem skills de meta-harness.
  - `mode=meta` (`Lilka-Meta`): anexa o pacote curado de skills de operação do Lilka (sem *prompt leakage*).
  - `mode=line` (`Lilka-Line`): dispara Line pré-estruturada (`Plan -> Impl -> Quality Gate`).
  - Converte `/logs/agent/lilka-trace.json` para o formato `AgentContext` / ATIF do Harbor (`n_input_tokens`, `n_cache_tokens`, `n_output_tokens`, `cost_usd`, trajetória completa e contagem de artifacts `.agents/` criados vs invocados).
- **`benchmarks/harbor/dsh_agent.py`:** adaptador equivalente para `@deepseek-ai/dsh` (se ausente no Harbor upstream) capturando trajetória e tokens sob o mesmo modelo/proxy.
- **Baselines nativos Harbor:** validar execução e extração de custos idênticas para `claude-code` e `cursor-cli` no mesmo ambiente Docker.

### 5.3 Pacote de Skills `Lilka-Meta` (Anti-Leakage Audit)
- Criar/revisar `benchmarks/skills/lilka-meta/` derivando de `lilka-harness-engineer`, `lilka-agent-agency-architect`, `lilka-workspace-manager` e guia curto de `@dotagents/sdk` (`defineTool` / `defineHook`).
- Incluir **heurística de custo-benefício explícita** na skill:
  - *Quando NÃO criar tools/Lines:* tarefas simples, únicas ou exploratórias rápidas (usar tools padrão + Code Mode `execute`).
  - *Quando criar tools/hooks/Lines:* padrões repetitivos de validação/transformação, invariantes rígidos de projeto, tarefas multi-estágio ou sequências no mesmo repositório.
- **Checklist anti-leakage:** revisão formal garantindo zero menção a nomes de benchmarks, repositórios de teste ou padrões de suites específicas.

### 5.4 Configuração e Execução das 3 Camadas (`benchmarks/config.yaml`)
Arquivo declarativo controlando todos os parâmetros ajustáveis antes de gastar créditos de API:
- `models`: lista de snapshots fixos (default sugerido: 1 modelo Anthropic para matriz completa `Lilka vs DSH vs Claude Code vs Cursor`, + 1 modelo DeepSeek/OpenAI para `Lilka vs DSH`).
- `budget`: teto USD por tarefa e por bateria; `repeats_k: 3` (para `pass@1` e `pass^k`).
- **Camada 1 — Padrão Externo (Harbor one-shot):**
  - Terminal-Bench 2.0 (20–30 tarefas estratificadas por categoria).
  - SWE-bench Verified (20–30 issues estratificadas por dificuldade/linguagem).
  - Execução piloto primeiro (5 tarefas × 1 seed) para validar paridade de containers, proxies, custos e parsers antes da bateria cheia.
- **Camada 2 — Sequência Stateful Multi-Tarefa (`benchmarks/suites/stateful/`):**
  - Runner dedicado sobre containers persistentes entre tarefas $t=1 \dots N$ (5–10 tarefas encadeadas por repo em 2–3 repositórios externos limpos: ex. TypeScript fullstack, Python CLI/API, Rust/Go).
  - Preservação simétrica entre tarefas: `.agents/` (Lilka), `CLAUDE.md` (Claude Code), `.cursor/rules` (Cursor), plugins/estado (DSH).
- **Camada 3 — Multi-Restrição com Invariantes (`benchmarks/suites/invariants/`):**
  - 8–12 tarefas compostas avaliadas por scripts determinísticos multi-gate (testes unit + integração + typecheck + lint + segurança + contrato de schema + proteção de arquivos proibidos).

### 5.5 Pipeline de Análise & Relatório (`benchmarks/analyze.py` ou `benchmarks/analyze.ts`)
- Consolida resultados de Harbor + Camadas 2 e 3 em JSON + Markdown (`benchmarks/reports/<run-id>/report.md`):
  - Tabela principal: `pass@1`, `pass^k`, violações de invariantes, falsos positivos de conclusão, USD efetivo (com cache), *harness overhead* (tokens do 1º turno), wall-clock time.
  - Painel **Self-Authoring ROI** (`Lilka-Meta` vs `Lilka-Base`): artifacts criados, % efetivamente invocados, $\Delta \text{pass@1}$, $\Delta \text{USD}$.
  - Gráfico/tabela de **curva de amortização** ($t = 1 \dots N$ na Camada 2).

---

## 6. Fase 4 — Tier 2: Full Developer CLI & Distribuição

**Objetivo:** evoluir o Tier 1 para uma ferramenta de terminal completa de primeira classe para desenvolvedores, com inicialização rápida e distribuição multiplataforma.

### 6.1 Desacoplamento de `HttpAdapterHost` (`CliAppModule`)
- Tornar `HttpAdapterHost` `@Optional()` nos 6 controllers HTTP-only (`recording-upload`, `knowledge-upload`, `chat-attachment`, `workspace-asset`, `audio-prompt`, `harness-history-file`) ou isolar rotas HTTP em um módulo de transporte separado.
- Criar `CliAppModule` bootável via `NestFactory.createApplicationContext(CliAppModule)` sem inicializar Fastify/tRPC no modo comando único (reduzindo memória e cold start).

### 6.2 Modo Daemon / Attach (`lilka serve`)
- `lilka serve` inicia o servidor local reutilizando o contrato de endpoint (`LILKA_DESKTOP_ENDPOINT_FILE` / socket local) e tRPC `AppRouter`.
- Comandos CLI detectam automaticamente um daemon ativo no mesmo `dataDir` (ou o desktop Lilka rodando!) para responder em milissegundos sem pagar o cold boot do NestJS + `ToolBootstrapService`; se não houver daemon, executam in-process (ou sobem daemon sob demanda com `--daemon`).

### 6.3 Subcomandos de Gestão
- `lilka projects [list|init|info|remove]`
- `lilka agents [list|show|create|update|delete]`
- `lilka lines [list|show|run|tasks|logs]`
- `lilka models [list|sync]` e `lilka providers [list|set-key|test]`
- `lilka skills [list|read|attach]`
- `lilka mcps [list|add|connect|disconnect|test]` e `lilka acps [list|configure]`
- `lilka doctor` (verifica `bun`, `sqlite3`, `sqlite-vec`, `harness-fs.node`, `git`, `SHELL`, providers configurados e saúde do SQLite).

### 6.4 Modo Interativo (REPL / TUI)
- `lilka chat` (ou `lilka` sem subcomando em TTY) com suporte a `--continue [conversationId]` e `--resume`.
- Renderização incremental em terminal (markdown, blocos colapsáveis de `tool-call` / `tool-result` / `reasoning`, indicador de tokens/custo em tempo real).
- `Ctrl+C` conectado a `ConversationGenerationRunService.cancel()`.
- Suporte interativo a `AcpUserPromptCoordinator` e checkpoints `waiting_input` (perguntas ao usuário no terminal).

### 6.5 Empacotamento e Release Multiplataforma
- Campo `"bin": { "lilka": "./bin/lilka" }` + pacote instalável e tarballs oficiais no GitHub Releases para `darwin-arm64`, `linux-x64` e `linux-arm64`.
- Script de instalação (`curl ... | sh` / `bun install -g`) + smoke test de instalação limpa no CI para os 3 alvos.
- *(Opcional futuro)* Suporte a single-binary `bun build --compile` extraindo addons nativos (`sqlite3`, `vec0.so`, `harness-fs.node`) + `dotagents-sdk` em cache versionado e ativando `BUN_BE_BUN=1` no `DotAgentsScriptRunnerService`.

---

## 7. Gates de Verificação (Definition of Done por Fase)

- **Qualidade de código em toda fase TS:**
  - `rtk bun run typecheck`
  - `rtk bun run lint`
  - `rtk bunx knip --config src/infrastructure/repo/configs/knip.json`
  - `rtk bun run check:runtime-policy`
- **Testes automatizados obrigatórios:**
  - Fase 0: testes unit/integração de `tools/`, `hooks/`, `tool-set-builder.adapter.test.ts` + novos testes de hot-reload mid-turn e hooks sem trust gate.
  - Fase 1: testes unitários para cada uma das 12 correções cirúrgicas + regressão de `test/e2e/electron/desktop-runtime-smoke.mjs` (garantir zero regressão no desktop app).
  - Fase 2: suíte `test/integration/cli/` completa + smoke do tarball gerado por `build-cli-runtime.ts`.
  - Fase 3: piloto de 5 tarefas no Harbor (verificando containers limpos, tokens/custos batendo com billing da API e zero truncamento de trace) **antes** de disparar a bateria completa.
  - Fase 4: testes de subcomandos, daemon attach/detach, cancelamento `SIGINT` e smoke CI em `linux-x64`, `linux-arm64` e `darwin-arm64`.

---

## 8. Matriz de Riscos & Mitigações

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| **Over-engineering do `Lilka-Meta` em one-shot** | Agente cria tools/Lines desnecessárias em tarefas simples e perde em custo/tempo na Camada 1. | Heurística explícita de custo-benefício nas skills + validação no piloto de 5 tarefas antes da bateria cheia. |
| **Incompatibilidade de libc em imagens Harbor** | Imagens Alpine/musl falham ao carregar `sqlite3`, `vec0.so` e `harness-fs.node`. | Alinhar imagens Harbor glibc (Debian/Ubuntu — padrão do Terminal-Bench e SWE-bench); validar `lilka doctor` no `setup()` do container. |
| **Custo elevado de API na bateria completa** | Rodar 6 harnesses × 60+ tarefas × $k=3$ pode escalar rapidamente. | Piloto obrigatório (5 tarefas, $k=1$) para calibrar custo/tarefa; `budget` hard-capped em `benchmarks/config.yaml`; começar Camada 1 com recorte estratificado de 20–30 tarefas. |
| **Assimetria de modelo no Cursor CLI** | Comparação contra Cursor pode confundir modelo/contexto proprietário com qualidade do harness. | Reportar comparação controlada (`Lilka vs DSH vs Claude Code` sob mesmo modelo/API) separada da comparação de produto ponta-a-ponta (incluindo Cursor CLI). |
| **Regressão de segurança no desktop ao remover trust de hooks** | Abrir repositórios não confiáveis no desktop executaria `.agents/hooks/` automaticamente. | Preservar `PRIVILEGED_PROJECT_TOOL_CAPABILITIES`, bloqueio de `.agents/.env`, trust de plugins nativos e documentar claramente a fronteira de execução do workspace no desktop e no CLI. |
| **Contaminação na Camada 2 usando o próprio repo `lilka`** | Skills/memórias ou familiaridade podem enviesar o Lilka no próprio repo. | Usar repositórios open-source externos limpos na Camada 2 (deixar o repo `lilka` no máximo como estudo de caso separado, fora do placar principal). |

---

## 9. Parâmetros Configuráveis Antes da Execução da Fase 3

Estes parâmetros não bloqueiam a implementação das Fases 0, 1, 2 e 4 — serão preenchidos em `benchmarks/config.yaml` ao iniciar a Fase 3:

1. **Snapshots exatos de modelos** (ex.: 1 modelo Anthropic + 1 modelo DeepSeek/OpenAI) e teto de orçamento (USD) para a bateria.
2. **Seleção dos 2–3 repositórios externos** da Camada 2 (com suas 5–10 tarefas sequenciais).
3. **Alvo de execução dos containers Harbor:** Docker local (Mac/Linux) vs sandbox cloud (Daytona/Modal) para paralelismo maior na bateria cheia.
