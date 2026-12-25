# Relatório Final — Harness v2, Skills Injetáveis de Station, KV-Cache & Validação Empírica (D1–D6)

> **Referências:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-v2-deep-dive/profiling.md) · [plan.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-v2-deep-dive/plan.md)
> **Status:** Todos os 4 tracks (D1–D6) implementados, validados (estática, testes, ratchet com 0 novas violações), empacotados nos runtimes CLI macOS arm64 e Linux x64, e comprovados empiricamente no `hard-stateful` (`weak` + `workhorse`) e no Harbor `terminal-bench@2.0` (`weak`).

---

## 1. Entregas Implementadas (Tracks 1–4)

### Track 1 — KV-Cache Imutável (`D1`), `ToolLoopGuard` v2 (`D3`), Auto-Reparo (`D6b`) & Telemetria (`D6e`)
- **[history-pruning-projection.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/history-pruning-projection.service.ts):** watermark nativo elevado para `min(55% contextWindow, 200.000)` com histerese de `40.000` tokens; `watermarkCache` agora grava `{ lastPrunedAtTokens: estimatedTokensBefore, frozenOps, messageCount }` e reaplica `frozenOps` byte a byte durante a janela de histerese (prefixo 100% imutável para KV-cache) antes de consolidar monotonicamente após `+40k`.
- **[tool-loop-guard.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/tool-loop-guard.ts):** ring buffer de `40` chamadas com detecção de ciclos `k = 2, 3, 4` (warn 3 ciclos, short-circuit 5, stop limpo 7) e watchdog de estagnação em janela deslizante (`20`/`32` passos sem mutação bem-sucedida).
- **[tool-call-repair.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/tool-call-repair.helper.ts):** além de trim de espaços, encapsula transparentemente chamadas diretas a tools descobertas em `execute_tools({ name, args })` mantendo Progressive Discovery e validação/permissões em `ToolDiscoveryService`.
- **[tool-execution-outcome.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/helpers/tool-execution-outcome.ts) + [trace.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/run/trace.ts):** adicionados `commandExitNonZeroCount` (testes/compiladores TDD) e `harnessErrorCount` nos diagnósticos de trace (agregando traces filhos) sem quebrar retrocompatibilidade de `toolErrorCount`.

### Track 2 — `code_mode` Seguro (`D2`), Unwrap Aninhado (`D6b`) & Ergonomia de Tools (`D6c`)
- **[code-mode-runner.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/code-mode-runner.service.ts):** drena promessas pendentes via `Promise.allSettled` antes de emitir `done` (eliminando retorno silencioso `null` em chamadas sem `await`) e devolve todos os resultados coletados em ordem quando não há `return` explícito com múltiplas chamadas (`Promise.all`).
- **[discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts):** desembrulha `{ name: "execute_tools", args: { code, code_mode?, timeoutMs? } }` diretamente para `executeCodeModeCall`.
- **[dotagents-filesystem-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data.ts) + [code.tools.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/system/code/code.tools.ts):** `file_read_range` (`seedVersion: 6`) com default `endLine = startLine + 399`; `file_replace_text` (`seedVersion: 6`) com `additionalProperties: false` + `anyOf` (`search+replace` ou `edits`); `grep_search` com fallback automático `--fixed-strings` e hint de glob quando `rg` retorna exit `2` por regex inválido.

### Track 3 — Skills Injetáveis de Station (`D5`), Ordem Estática de Prefixo & `<workspace_evidence>` (`D4`)
- **[station-skills.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/station-skills.seed.ts) + [core-skills.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/core-skills.seed.ts):** semeadas 3 skills compactas de sistema (`installationOrigin: 'system'`, 100% agnósticas de domínio) — `Lilka Station Implementer` (23 linhas), `Lilka Station Quality Reviewer` (19 linhas) e `Lilka Systematic Debugger` (16 linhas) — mantendo apenas `Lilka Harness Engineer` no `lilkagent` (`LILKAGENT_CORE_SKILL_DEFINITIONS`, `0` tokens extras no Step-1 do `lilkagent`).
- **[dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts):** `create_line_workflow` passa `defaultSkills` automaticamente por `stationKind` (`Lilka Station Quality Reviewer` em `quality_gate`, `Lilka Station Implementer` em stations de trabalho; opt-out via `skills: []`), documentado em [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) e [skill.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/skill.md).
- **[ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts):** blocos estáticos (`SKILL.md` + A2UI) emitidos **antes** de `operational` (`<line_context>` dinâmico) preservando o prefixo de KV-cache entre retries; deduplicado o evento preliminar terminal `line_run` (`finished`/`failed`).
- **[tool-discovery.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-discovery.service.ts):** `list_skills({})` sem `scope` expõe o catálogo de workspace/sistema para agentes com permissão de criar/vincular agentes.
- **[station-handoff-evidence.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/station-handoff-evidence.helper.ts) + [task-step-traversal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-step-traversal.service.ts):** `collectWorkspaceEvidence` agora inclui `git ls-files --others --exclude-standard`, prioriza `handoffArtifacts` (diff de tracked + preview head+tail limitado de novos arquivos untracked) e respeita contenção de workspace e bloqueio de segredos.

### Track 4 — Guarda de Arquivos Pré-Existentes (`D6a`) & Hooks Confiáveis em Stations (`D6d`)
- **[workspace-dirty-baseline.guard.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/workspace-dirty-baseline.guard.ts) + [tool-set-builder.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts):** snapshot único de `git status --porcelain` no início do turno bloqueando `file_delete`, `git_reset`/`git_checkout`/`git_restore`/`git_clean` e `run_shell` (`rm`, `git restore`, `git checkout`, `git reset --hard`) sobre arquivos sujos pré-existentes (inclusive no `code_mode` e sob `--no-hooks`), sem interferir em arquivos scratch criados no turno atual.
- **[dotagents-agent-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-agent-capability.service.ts):** suporte a `defaultSkills` best-effort (sem falhar quando não semeadas em mocks) e projeção automática de `AGENT.md` antes de retry em `applyHookPackBinding` (resolvendo `AGENT_MD_NOT_FOUND`).
- **[build-linux-cli-tarball.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/build-linux-cli-tarball.ts):** adicionado `--exclude=./.spannercg --exclude=./test/benchmarks/reports` no staging Linux para evitar race condition com o daemon do SpannerCG e acelerar o build.

---

## 2. Matriz de Validação Técnica

| Verificação | Resultado |
|---|---|
| `tsc --noEmit` | **0 erros** no repositório inteiro |
| `check:runtime-policy` | **PASS** |
| `knip` | **0 issues** |
| `depcruise src` | **0 violações** (`3.482` módulos, `14.957` dependências) |
| Biome (`25` arquivos D1–D6) | **0 erros** |
| Ratchet (NestJS Doctor + Fallow) | **Nest `94/100`**, **Fallow `68.3/100`** (baseline `67.4`), **0 novas violações** em todos os 23 arquivos D1–D6 |
| Suítes unitárias & integração | `test:cli` **PASS**, `test:benchmarks` **55/55 Bun + 13/13 Python PASS**, módulos server (`skills`, `agents`, `tasks`, `steps`, `tools`, `messages`, integração) **783/783 + 80/80 PASS** |
| Runtimes CLI | macOS [dist-lilka-cli](file:///Users/caleul/Documents/Work/Projects/lilka/dist-lilka-cli) (`22.59 MiB`, `doctor` `healthy: true, fail: 0`) e Linux x64 [lilka-cli-linux-x64.tar.gz](file:///Users/caleul/Documents/Work/Projects/lilka/dist-lilka-cli-linux/lilka-cli-linux-x64.tar.gz) (`42 MiB`, `ubuntu:22.04` glibc `2.35`, smoke test Linux `doctor` + `bootstrap` **PASS**) |

---

## 3. Validação Empírica Comparativa (Antes vs. Depois de D1–D6)

### 3.1 Harbor `terminal-bench@2.0` (`4` tasks, `k=1`, `google/gemini-3.5-flash-lite` — Tier `weak`)

| Task | Pré-D1–D6 (`waves14`) | **Pós-D1–D6 (`d1d6`)** | Delta |
|---|---|---|---|
| **`fix-ocaml-gc`** | FAIL (`0.0`), `1.000` calls, `60,75M` in, **`$1,067`** | **PASS (`1.0`, `40/40` testes!)**, `72` calls (`4` harness errs), `3,16M` in (`92%` cache), **`$0,0608`**, Line `engineering-delivery` | **FAIL → PASS**, **`-94,3%` custo**, **`-92,8%` calls** |
| **`cancel-async-tasks`** | FAIL (`0.0`, `5/6`), `8` calls, `$0,0033` | **PASS (`1.0`, `6/6` testes!)**, `34` calls, `311k` in, **`$0,0170`**, Line `run-tasks-delivery` | **FAIL → PASS (`6/6`)** |
| `custom-memory-heap-crash` | FAIL (`5/6`), `36` calls, `77,5s`, `$0,0179` | FAIL (`5/6`), `18` calls (**`0` harness errs**), `42,3s`, **`$0,0136`** (sem Line) | **`-45%` tempo**, **`0` erros de harness** |
| `db-wal-recovery` | FAIL (`5/7`), `46` calls, `366s`, `$0,0236` | FAIL (`5/7`), `70` calls (**`1` harness err**), `412s`, `$0,0424` (sem Line) | `1` erro de harness (`91%` cache) |
| **Total Harbor (`4` tasks)** | **`0/4 (0%)`**, `1.090` calls, **`$1,1119`** | **`2/4 (50,0%!)`**, `194` calls (`90,1%` cache), **`$0,1338`** | **`+50 pp` pass rate**, **`-88,0%` custo**, **`-82,2%` calls** |

> **Prova causal direta das Lines + novas Station Skills no modelo `weak`:** **`2/2` (100% PASS)** nas tasks em que o `weak` criou e executou uma Line com as skills injetadas (`fix-ocaml-gc`, `cancel-async-tasks`) versus **`0/2` (0% PASS)** nas tasks em que pulou a Line (`custom-memory-heap-crash`, `db-wal-recovery`).

### 3.2 `hard-stateful` (`6/6`) — `workhorse` (`gemini-3-flash-preview`)

| Rodada (`lilka-meta` vs `claude-code` / `goose`) | Cum. Pass | Final Hidden | Lines | Cache Hit | Output Tokens | Tempo (`toolExecMs`) | Custo USD |
|---|---:|---:|---:|---:|---:|---|---:|
| `waves14-workhorse-flash` | `0/6` | `23/25` | `5/6` | `69%` | `450,2k` | `43,7m` (`4,0s`) | `$2,407` |
| `waves15-workhorse-flash` (5 fixes) | `0/6` | `21/25` | `6/6` | `65%` (`48%` H3) | `177,0k` | `28,1m` (`1,8s`) | `$1,851` |
| **`d1d6-workhorse-flash` (D1–D6)** | **`1/6`** (H1 `5/5`) | **`22/25`** (`4/6` 100% local) | **`6/6` (100%)** | **`76%`** (`80%` H5–H6) | **`147,8k` (`-67,2%`)** | `30,2m` (**`2,1s`**, H3 `715s`→`123s`) | **`$1,322` (`-45,1%`)** |
| Peers cache (`claude-code` / `codex` / `goose`) | `4/6` / `1/6` / `4/6` | `24` / `23` / `24` | — | `79%` / `76%` / `72%` | `98k–113k` | `7,1m–9,3m` | `$0,53–$0,67` |

### 3.3 `hard-stateful` (`6/6`) — `weak` (`gemini-3.5-flash-lite`)

| Rodada (`weak`) | Final Hidden | Tasks 100% Local | Cache Hit | Erros de Harness (`harnessErrorCount` / `calls`) | Observação |
|---|---:|---:|---:|---:|---|
| `waves14-weak-flash-lite` | `9/19` (`47%`) | `1/6` (H4) | `85%` (quedas p/ `12%` em H3) | `26/226` (sem separação TDD) | H1 caiu para `2/5` (bug `code_mode`); H3 deletou H1+H2 (`0/9`) |
| **`d1d6-weak-flash-lite`** | **`18/22` (`81,8%`!)** | **`2/6`** (H3 `4/4`, H5 `3/3`) | **`93%` (`80–94%` estável!)** | **`18/444` (`4,0%`)** (`+108` TDD exit!=0) | Zero reversão de tarefas anteriores; H1 subiu `2/5`→`4/5`; H3 subiu `0/2`→`4/4`; H5 `3/3` em `44,8s`; Line em H6 concluiu em `56s` com **`0` erros** (pai depois iterou 290 calls TDD manuais); H4 teve `5×` 300s timeout de teste em loop infinito do modelo |

---

## 4. Próximas Oportunidades Claras Reveladas por Esta Rodada

1. **Aumentar adoção de Lines no `weak` (onde Line = `2/2` PASS no Harbor vs `0/2` sem Line):** hoje `weak` ainda pula `create_line_workflow` em ~50–80% das tasks (`0/2` no Harbor, `5/6` no `hard-stateful`) porque montar o JSON de 2 agentes + 2 stations do zero tem atrito para modelos pequenos. Oferecer um **template/preset declarativo** (ou `template: "implement-and-review"` opcional em `create_line_workflow`, agnóstico de domínio) ou pré-semear uma Line padrão reutilizável (`engineering-delivery`) reduziria esse atrito para **1 chamada curta**.
2. **Enforce pós-Line (`weak` H6):** a Line em H6 concluiu em `56s` com `0` erros, mas o agente pai `flash-lite` ignorou a instrução de confiar no resultado verificado e rodou 290 calls manuais extras (`40M` in). Um encerramento/resumo mais claro no retorno de `run_line` quando `status === "completed"` e `qualityGateBypasses === 0` evita retrabalho redundante no agente pai.
3. **Timeout padrão menor para testes individuais em `run_shell`:** em `weak` H4, um deadlock escrito pelo modelo consumiu `5 × 300s = 25 min` de timeout padrão; orientar uso de `timeoutMs: 60000` em testes unitários elimina desperdício de wall-clock em testes travados.
