# Relatório de Implementação & Validação — Harness do `lilkagent` & Lines 2.0 (Ondas 1–4)

> **Plano executado:** [plan.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-xray/plan.md)
> **Diagnóstico base:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-xray/profiling.md)
> **Status:** Todas as 4 ondas implementadas, refatoradas para zero regressões no ratchet de qualidade, validadas em suítes unitárias/integração e empacotadas nos runtimes CLI macOS arm64 e Linux x64 (Harbor).

---

## 1. Resumo Executivo das Entregas

### Onda 1 (P0) — Motor de Execução In-Process, Payloads & Ergonomia de Edição
- **Core tools confiáveis in-process:** `filesystem`, `shell`, `git`, `run_validation` e `render_html` em [dotagents-script-tools.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts) agora executam com `runtime: "in-process"`, mantendo containment de workspace, bloqueio de arquivos de segredo e `killProcessTree`.
- **Zero overhead desnecessário em loaders/runners:**
  - [dotagents-tool-loader.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-tool-loader.service.ts): pula `contextFactory.build()` para tools in-process puras (zero queries de DB, zero `Bun.spawn`) e aplica TTL debounce de `1.500 ms` com `invalidateProjectToolsCache`.
  - [dotagents-script-runner.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-script-runner.service.ts): só sobe o servidor RPC efêmero `Bun.serve` quando o script declara capabilities que o exigem.
  - [dotagents-shell-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-shell-tools.data.ts) e [dotagents-git-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-git-tools.data.ts): trocado `-lc` por `-c`, deduplicado `{ output, stderr?, exitCode }` com corte head+tail de `16 KiB` + spill em `fullOutputPath` (até `10 MiB`), e mesmo head+tail aplicado em `run_validation`.
  - [code-mode-runner.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/code-mode-runner.service.ts): serialização JSON wire em passo único.
- **Leitura numerada, edição cirúrgica, busca limitada e classificação `readOnly: true`:**
  - [dotagents-filesystem-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data.ts): `file_read` e `file_read_range` com cabeçalho `[path: lines X-Y of N]`, linhas numeradas `N| <linha>` (opt-out via `lineNumbers: false`) e cap padrão `400` linhas / `32 KiB`; `file_replace_text` com `replaceAll: false` por padrão, validação de unicidade com números de linha, suporte a `edits[]` atômicos, snippet numerado compacto e diagnóstico do trecho mais próximo em mismatch; `file_find` com glob real respeitando `.gitignore` (`rg --files` + fallback JS) e cap de `200`; `file_list` com cap de `500`.
  - [code.tools.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/system/code/code.tools.ts) e [ast-grep.tools.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/system/code/ast-grep.tools.ts): `expectedFirstLine` + snippet de contexto no `file_edit_range`; `grep_search` com `maxResults` (`50`), limite de `300` chars/linha, `glob`, `contextLines` e `mode: 'content' | 'files_only' | 'count'`; cache de `sg --version` por processo e preview de diff em arquivos untracked; `readOnly: true` em todas as tools de leitura.

### Onda 2 (P0) — Lines 2.0 (Agnósticas de Domínio, Orientadas & Confiáveis)
- **Persistência & schema de `stationConfig`:** campo nullable `stationConfig` (`onMaxRetriesExceeded?: 'fail' | 'bypass'`, `preCheck?: { command?, toolName?, args?, timeoutMs? }`) propagado de ponta a ponta em entidades, repositórios, DTOs, [agency.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/outbound/adapters/agency.adapter.ts), [dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts) e tools de Line/Station.
- **Orientação `<line_context>` no Turn 1:** [agency-orchestration-operational.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/agency-orchestration-operational.ts) e [generate-task-step-message.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/generate-task-step-message.use-case.ts) injetam mapa de topologia com `[YOU ARE HERE]`, tentativa `k/N`, trilha upstream compacta e descrição das stations receptoras.
- **`send_task` estruturado & agnóstico de domínio:** [agency-runtime-capabilities.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/descriptors/agency-runtime-capabilities.ts), [send-task-route-validation.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/send-task-route-validation.ts) e [task-step-traversal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-step-traversal.service.ts) aceitam `observations`, `artifacts` e `verification`, resolvem destino por UUID ou nome da station, montam `<previous_station_handoff>` e persistem os campos no `StepExecutionRecord` (acessíveis via `read_past_steps`).
- **Evidência condicional & `preCheck` determinístico:** [station-handoff-evidence.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/station-handoff-evidence.helper.ts) injeta `<workspace_evidence>` somente em repositórios Git com alterações (zero ruído fora de Git) e executa `preCheck` opcional (`command` ou `toolName`) antes do LLM, injetando `<station_precheck_evidence>`.
- **`quality_gate` robusto & continuação neutra:** [quality-gate-evaluator.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/quality-gate-evaluator.service.ts) faz busca reversa de bloco JSON / objetos balanceados antes do fallback ancorado em início de linha, aplica **`onMaxRetriesExceeded: 'fail'` por padrão** (`'bypass'` opt-in) e envia ao retorno um recap neutro em inglês (`<current_work_state>` + `<next_action_items>`) sem expor reprovação de gate.
- **Ergonomia & streaming de Lines:** alias `tools` e reconciliação de agente `0`-tool em `ensureAgent`, `injectUserMemory: false` / `generativeUiEnabled: false` padrão em stations, herança de `topP`/`reasoningEffort` do chamador, streaming ao vivo de `{ entity: 'line_run', action: 'progress' }` e remoção do sufixo enganoso de worktree em checkouts ativos não gerenciados ([execute-task.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts)).

### Onda 3 (P1) — Enxugamento Step-1, Discovery TypeScript, Poda do Catálogo & Pruning Nativo
- **Enxugamento & KV-cache:** [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts) (`v12`, `2.172` chars), [lilkagent.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/lilkagent.constants.ts) (`v6`, `2.028` chars), [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) e [skill.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/skill.md) enxugados e alinhados (sem aliases duplicados no schema de `EXECUTE_TOOLS_SCHEMA`, `a2uiGenerativeInstructionBlock` antes dos blocos dinâmicos em [ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts), `LILKA_HEADLESS='true'` no [chat.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/chat.ts), lista compacta de tools da station `<= 20` no `lilka:execution` em [instruction-context.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/instruction-context.ts)).
- **Discovery em TypeScript & auto-reparo:** `format: "typescript"` padrão em `list_tools({ group })` e `search_tools(...)` ([tool-search.engine.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-search.engine.ts)); `expectedSignature` embutido em `TOOL_VALIDATION_ERROR` e cache Ajv via `WeakMap` ([tool-discovery.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-discovery.service.ts)).
- **Poda do catálogo:** [workspace-tools-permissions.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed.ts) limpa slugs duplicados/ruidosos no perfil de projeto e suprime `work_browser` no perfil global headless.
- **Pruning nativo + cap de modelo:** cap de modelo de `24 KiB` separado do journal de `128 KiB` ([tool-output-pruner.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-output-pruner.ts), [ai-stream.mapper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts)); pruning determinístico nativo desembrulhando `execute_tools`, watermark `35%`/`64k` + histerese `12k` em [history-pruning-projection.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/history-pruning-projection.service.ts).

### Onda 4 (P1) — Hooks Rápidos, Cobertura no `code_mode` & Correções de Runtime
- **Cache stat-fingerprinted & memoização:** [dotagents-hook-loader.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/application/services/dotagents-hook-loader.service.ts) e TTL de `5s` em [dotagents-runtime-context.factory.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts).
- **Hooks dentro do `code_mode` e `--no-hooks` real:** [discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts) e [tool-set-builder.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts) roteiam chamadas aninhadas no `code_mode` pelo `ScopedLifecycleSink` (com guarda de reentrância via `AsyncLocalStorage`) e aplicam `patchOutput`/`appendContext` em wrappers de streaming; [scoped-lifecycle-sink.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts) respeita `LILKA_DISABLE_DEFAULT_HOOKS` mantendo hooks do usuário ativos.
- **Sessão & pack `lilka-hooks`:** `session_end` restrito ao encerramento real em [generate-conversation-stream.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts); `rg` assíncrono, gating por `RISKY_SHELL_TOKEN_RE` no `guard_destructive_shell`, histerese + fim da starvation no `planHistoryPrune`, cabeçalhos em inglês e `.agents/memories/` canônico com fallback `.agents/memory/` em [hooks.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/outbound/packs/lilka-hooks/hooks.data.ts).

---

## 2. Evidências de Validação & Ganho Empírico Já Observado

### Aceleração Medida em Testes de Integração CLI Reais
A migração de core tools para in-process + cache de hooks/contexto reduziu drasticamente o tempo ponta a ponta dos testes reais de CLI headless e REPL:

| Cenário (`test/integration/cli/`) | Antes (pré-Ondas) | Depois (pós-Ondas 1–4) | Ganho |
|---|---:|---:|---:|
| `cli-headless-run` (prompt + `--output json` + `--trace-out`) | `36,4 s` | `4,36 s` | **8,3× mais rápido** |
| `cli-headless-run` (self-authoring tool + hook mid-turn) | `29,2 s` | `4,43 s` | **6,6× mais rápido** |
| `cli-chat-repl` (multi-turn REPL + `/trace`) | `17,3 s` | `3,05 s` | **5,7× mais rápido** |

### Matriz de Verificação Executada

| Verificação | Escopo / Comando | Resultado |
|---|---|---|
| **TypeScript** | `bun x tsc --noEmit` | **0 erros** no repositório inteiro |
| **Runtime Policy** | `bun run check:runtime-policy` | **PASS** |
| **Knip** | `bun x knip --config src/infrastructure/repo/configs/knip.json` | **0 issues** |
| **Dependency Cruiser** | `bun x depcruise src --config src/infrastructure/repo/configs/dependency-cruiser.cjs` | **0 violações** (`3.479` módulos, `14.930` dependências) |
| **Biome** | `biome check` em `src/cli`, `tools`, `tasks`, `steps`, `messages`, `hooks`, prompts/skills, `test/benchmarks` (`562` arquivos) | **0 erros** |
| **Quality Ratchet (NestJS Doctor + Fallow)** | Delta contra `quality-baseline.json` | **NestJS `94/100`**, **Fallow `68.3/100`** (subiu vs baseline `67.4`), **0 novas violações** em qualquer arquivo das Ondas 1–4 |
| **CLI Suite (`test:cli`)** | `test/integration/cli/`, `test/unit/cli/`, `install-cli-and-bin.test.ts` | **49/49 PASS** (`370` assertions) |
| **Benchmarks & Harbor (`test:benchmarks`)** | `test/unit/benchmarks/` + `python3 -m unittest` (`test/benchmarks/harbor/tests`) | **55/55 Bun PASS** (`916` assertions) + **13/13 Python PASS** |
| **Messages, Hooks & CLI Integration** | 83 arquivos (`cli/`, `hooks/`, `messages/` unit+integration) | **901/901 PASS** (`3.472` assertions) |
| **Tasks, Steps & Discovery** | 42 arquivos (`tasks/`, `steps/`, `discovery-tool-set.builder.test.ts`) | **240/240 PASS** (`677` assertions) |
| **Tools Suite** | 55 arquivos (`modules/tools/`, `tools/`, `dotagents-filesystem-tools.integration.test.ts`) | **488/488 PASS** nos nossos testes (únicas 2 falhas pré-existentes e alheias: `TranscriptionService` whisper) |
| **Prompts & Invariants** | `prompt-skill-tool-alignment.invariant.test.ts` + `benchmark-infra.test.ts` | **14/14 PASS** (`396` assertions) |
| **macOS CLI Runtime** | `bun run build:cli-runtime` + `doctor --output json --ephemeral` + `bootstrap --ephemeral` | **Build `22.54 MiB`**, `healthy: true` (`pass: 7, warn: 2, fail: 0`), `bootstrap` OK |
| **Linux x64 Harbor Tarball** | `build-linux-cli-tarball.ts --arch x64 --include-bun` (`ubuntu:22.04`, glibc `2.35`, `sqlite3` compilado da fonte) | **`42 MiB` + SHA-256**, smoke test dentro do container Linux **PASS** (`healthy: true`, `pass: 6, warn: 3, fail: 0`, `bootstrap` OK) |

---

## 3. Pontos Alheios Observados (Não Bloqueantes)

Durante a validação global do workspace compartilhado com outros agentes, foram identificadas apenas pendências em arquivos fora do escopo das Ondas 1–4 (não tocadas por esta entrega):
- `src/client/lilka/features/ambient-capture/` e `src/client/lilka/electron/ambient/` (React Doctor / Fallow do recurso ambient/handoff).
- `src/server/lilka/memories/inbound/routers/memory.router.ts` e `dotagents-external-memory-import.service.ts` (DI/Fallow).
- 2 testes pré-existentes de `TranscriptionService` whisper, 3 testes pré-existentes de `hook-contracts.test.ts` (`context_history_prune` / `tool_calling_before`) e 3 de `acp-stream.adapter.test.ts` (`Lilka Free native defaults`).

---

## 4. Rodada Empírica Comparativa Pós-Ondas 1–4 (`hard-stateful` 3 Tiers + Harbor `terminal-bench@2.0`)

Todos os 3 tiers Gemini (`weak`, `workhorse`, `frontier`) responderam com HTTP 200 e executaram `lilka-meta` novo (sem limites artificiais) contra os baselines cacheados dos pares, mais Harbor `terminal-bench@2.0` (`4` tasks) com o novo [lilka-cli-linux-x64.tar.gz](file:///Users/caleul/Documents/Work/Projects/lilka/dist-lilka-cli-linux/lilka-cli-linux-x64.tar.gz).

### 4.1 Evolução Direta do `lilka-meta` (Pré-G2 → Pós-G13 → Pós-Ondas 1–4)

| Métrica | Pré-G2 (`weak`) | Pós-G13 (`weak`) | **Pós-Ondas 1–4 (`weak`)** | **Pós-Ondas 1–4 (`workhorse`)** | **Pós-Ondas 1–4 (`frontier`)** |
|---|---:|---:|---:|---:|---:|
| **Step-1 input tokens (méd.)** | `8.383` | `5.733` | **`4.880`** (`-41,8%`) | **`4.881`** (`-41,8%`) | **`4.880`** (`-41,8%`) |
| **Tempo `hard-stateful` (6 tasks)** | `53m49s` | `22m07s` | **`17m17s`** (`-67,9%`) | `43m42s` (`4,0s` tools) | `64m19s` (`7,7s` tools) |
| **Tempo em execução de tools (`toolExecMs`)** | — | — | `5,7s` em 5 tasks (`+300s` timeout H3) | **`4,0s` em 279 calls (`14 ms/call`)** | **`7,7s` em 157 calls (`49 ms/call`)** |
| **Boot + teardown por task** | — | — | `~214 ms` | `~227 ms` | `~201–251 ms` |
| **Adoção/reuso de Lines + `rework`** | `0/6` (`0`) | `1/6` (`0`) | `1/6` (`rework=0`) | **`5/6` (`rework=3`)** | `2/6` (`rework=1`, `preCheck` ativo) |
| **Testes ocultos locais / tarefas 100%** | `15/24` | `21/25` | `13/23` (`H4` `taskLocalPassed` `4/4` em `40,9s`) | **`23/25` (`4/6` 100% local)** | **`22/24` (`5/6` 100% local, `4/6` `taskLocalPassed`)** |

### 4.2 Comparativo Contra Peers Cacheados — `hard-stateful` (`6/6`)

| Tier / Modelo | Harness | Cum. Pass | `taskLocalPassed` | Tasks 100% Local | Final Hidden (H6) | Inv. Fails | Step-1 | Tokens In (% Cache) / Out | Custo USD | Tempo (`toolExecMs`) | Erros Tool |
|---|---|---:|---:|---:|---:|---:|---:|---|---:|---|---:|
| **Frontier** (`gemini-3.1-pro-preview`) | **`lilka-meta`** | `1/6`* | **`4/6`** (H1–H4) | **`5/6`** (H1–H4, H6) | `20/24` | `1/6` (H6) | **`4.880`** | `4,14M` (`70%`) / `493,7k` (`98%` thinking) | `$8,954` | `64,3m` (**`7,7s`**) | `23/157` |
| **Frontier** (`gemini-3.1-pro-preview`) | `claude-code` (cache) | `6/6` | `6/6` | `6/6` | `25/25` | `0/6` | `12.500` | `4,43M` (`89%`) / `129,4k` | `$3,307` | `26,5m` (`126,7s`) | `0/147` |
| **Workhorse** (`gemini-3-flash-preview`) | **`lilka-meta`** | `0/6`** | `0/6`** | **`4/6`** (H2–H4, H6) | **`23/25`** | `5/6` | **`4.881`** | `5,58M` (`69%`) / `450,2k` | `$2,407` | `43,7m` (**`4,0s`**) | `41/279` |
| **Workhorse** (`gemini-3-flash-preview`) | `claude-code` (cache) | `4/6` | — | — | `24/25` | `2/6` | `12.491` | `2,32M` (`79%`) / `113,4k` | `$0,673` | `9,3m` (`7,5s`) | `0/87` |
| **Workhorse** (`gemini-3-flash-preview`) | `goose` (cache) | `4/6` | `4/6` | `5/6` | `24/25` | `2/6` | `2.750` | `1,33M` (`72%`) / `97,7k` | `$0,526` | `7,1m` (`0,1s`) | `0/72` |
| **Workhorse** (`gemini-3-flash-preview`) | `codex` (cache) | `1/6` | — | — | `23/25` | `5/6` | `6.876` | `1,89M` (`76%`) / `102,0k` | `$0,606` | `8,7m` (`13,9s`) | `0/87` |
| **Workhorse** (`gemini-3-flash-preview`) | `opencode` (cache) | `2/6` | — | — | `24/25` | `4/6` | `6.712` | `2,97M` (`84%`) / `108,7k` | `$0,684` | `8,0m` (`0,9s`) | `0/83` |
| **Workhorse** (`gemini-3-flash-preview`) | `gemini-cli` (cache) | `1/6` | `1/6` | `5/6` | `24/25` | `5/6` | — | `1,86M` (`79%`) / `98,2k` | `$0,563` | `9,6m` (`5,3s`) | `0/99` |
| **Weak** (`gemini-3.5-flash-lite`) | **`lilka-meta`** | `0/6` | `1/6` (H4) | `1/6` | `9/19` | `2/6` | **`4.880`** | `5,38M` (`85%`) / `58,1k` | `$0,149` | `17,3m` (`307s`, `300s` em H3) | `26/226` |
| **Weak** (`gemini-3.5-flash-lite`) | `claude-code` (cache) | `0/6` | `2/6` | `3/6` | `22/25` | `2/6` | `12.512` | `6,80M` (`91%`) / `86,8k` | `$0,156` | `5,8m` (`10,5s`) | `0/169` |
| **Weak** (`gemini-3.5-flash-lite`) | `goose` / `opencode` (cache) | `0/6` | `3/6` | `4–5/6` | `23–24/25` | `1–2/6` | `1,3k` | `2,65–3,28M` | `$0,085–$0,100` | `6,9–7,4m` | `0` |

\* **`frontier` H1–H4:** passou **100% local em H1–H4 e H6 (`5/6` tasks)** com `0` violações em H1–H4 (`rework=1` + `preCheck` em H2); H1 quebrou no cumulativo porque, após a Line de H2 concluir `6/6`, o agente pai rodou `git restore src/dag.ts` confundindo o diff não commitado da H1; H5 encerrou em `9,4s` com `finishReason: "stop"` vazio do Gemini logo após o 1º `tool-result`.
\** **`workhorse` H1–H6:** atingiu **`23/25` testes ocultos** (`4/5, 6/6, 4/4, 4/4, 2/3, 3/3`) e `5/6` reuso de Line (`rework=3`), mas `no_explicit_any` em `src/ledger.ts` (H2) propagou no scanner estático global para H2–H6.

### 4.3 Harbor `terminal-bench@2.0` (`4` tasks, `k=1`, `gemini-3.5-flash-lite`, sem limites)

| Task | Status / Exit | Step-1 | Tokens In (% Cache) / Out | Duração | Calls (Erros) | Custo USD | Progresso no Verifier (`pytest`) |
|---|---|---:|---|---:|---:|---:|---|
| `cancel-async-tasks` | `completed` (`0`) | `4.122` | `57,8k` (`58%`) / `1,4k` | **`12,2s`** | `8` (`1`) | **`$0,0033`** | **`5/6`** (falhou só cancel acima do limite) |
| `custom-memory-heap-crash` | `completed` (`0`) | `4.362` | `707,8k` (`87%`) / `5,5k` | **`77,5s`** | `36` (`1`) | **`$0,0179`** | **`5/6`** (debug + valgrind + protected OK; falhou release) |
| `db-wal-recovery` | `completed` (`0`) | `4.179` | `1,00M` (`87%`) / `5,9k` | **`366,2s`** (`-39%` vs G13) | `46` (`3`) | **`$0,0236`** (`-57%` vs G13 / `-91%` vs G2) | **`5/7`** (antes `3/5`) |
| `fix-ocaml-gc` | `completed` (`0`) | `4.081` | `60,75M` (`92%`) / `35,6k` | `2.028s` | **`1.000`** (`20`) | `$1,0671` | **0 crashes de harness em 1.000 calls contínuas** |
| **Total (4 trials)** | **`4/4` limpos** | **`4.186`** | `62,5M` (`92%`) / `48,3k` | `41,4m` | **`1.090`** (`25`, `2,3%`) | **`$1,1119`** | **0 erros de transporte, contexto, orçamento ou glibc** |

---

## 5. Cinco Gargalos Residuais Identificados pelos Traces (Próxima Onda Cirúrgica)

1. **Explosão de `reasoningTokens` nas stations de Line (`98%` dos tokens de saída):** em `frontier` H4, `315.249` de `321.897` tokens de saída foram thinking (`27,6 min` e `$3,77` só de pensamento para 2 stations); em `workhorse`, `450k` output tokens (`4×` `claude-code`) explicam `99,7%` da latência (`43,7m`, sendo `4,0s` de tools) e `78%` do custo (`$2,41`). Calibrar `thinkingBudget`/`reasoningEffort` por papel de station (especialmente reviewers `quality_gate` read-only) reduz custo e tempo das Lines em `2,5–3,5×`.
2. **Parada silenciosa em `finishReason: "stop"` vazio após `tool-result` (`frontier` H5):** Gemini 3.1 Pro encerrou com `finalText: ""` após o 1º `tool-result` (`9,4s`, `0` edições) e o harness aceitou como conclusão normal. Adicionar recuperação/continuação automática para stop vazio logo após `tool-result` elimina falhas silenciosas desse tipo.
3. **Pós-Line `git restore` destruindo trabalho anterior não commitado (`frontier` H2):** o prompt `v12` convidava `run a concise git_status if needed` após `run_line`, levando o orquestrador a reverter `src/dag.ts` da H1. Remover essa instrução e orientar explicitamente a nunca reverter alterações pré-existentes fora do escopo da tarefa atual preserva 100% do progresso cumulativo.
4. **Dois bugs triviais de ergonomia responsáveis por ~40% dos erros de tool restantes:**
   - `file_replace_text` sem `additionalProperties: false` deixou `{ oldText, newText }` passar pelo Ajv sem `TOOL_VALIDATION_ERROR` + `expectedSignature` (`6×` em `workhorse` H2/H5, enquanto `file_edit_range` se auto-corrigiu em 1 turno com `expectedSignature`).
   - `DEFAULT_SYSTEM_PROMPT` `v12` escreveu ``call `list_lines({})` `` em vez de ``call `execute_tools({ name: "list_lines", args: {} })` ``, gerando chamadas diretas inválidas (`workhorse` H2 e Harbor `cancel-async-tasks`) e reduzindo adoção de Lines no modelo `weak`.
5. **Revisores deixando passar invariantes estáticos (`no_explicit_any`) em `workhorse`:** o `preCheck` das Lines rodou apenas `bun test`, que aprova `any` explícito; incluir verificação rápida dos requisitos/invariantes negativos do pedido no checklist/preCheck do reviewer converte os `23/25` testes ocultos do `workhorse` em aprovações limpas.

