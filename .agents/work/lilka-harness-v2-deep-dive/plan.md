# Plano de Evolução — Harness v2, Skills Injetáveis de Station, KV-Cache & Confiabilidade (D1–D6)

> **Base técnica:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-v2-deep-dive/profiling.md)
> **Objetivo:** Corrigir os 6 gargalos estruturais provados nos traces `waves14`/`waves15` mantendo Progressive Discovery (`list_tools`, `search_tools`, `execute_tools`), Lines 100% agnósticas de domínio e zero regras acopladas a benchmarks.

---

## Arquitetura dos 4 Tracks Paralelos

| Track | Itens Cobertos | Arquivos-Chave | Meta Mensurável |
|---|---|---|---|
| **Track 1** | **D1** (histerese KV-cache), **D3** (`ToolLoopGuard` ciclos + estagnação), **D6b** (`repairToolCall` proxy-wrap), **D6e** (telemetria TDD vs erros de harness) | `history-pruning-projection.service.ts`, `tool-loop-guard.ts`, `tool-call-repair.helper.ts`, `tool-execution-outcome.ts`, `trace-summary.ts` | KV-cache estável `>= 85%` sem thrashing pós-64k; ping-pong `k=2..4` barrado; `0` erros em chamadas diretas a tools descobertas |
| **Track 2** | **D2** (`code_mode` auto-await + todos os resultados), **D6b** (unwrap `execute_tools` aninhado), **D6c** (`file_read_range`, `file_replace_text` `anyOf`, `grep_search` fallback) | `code-mode-runner.service.ts`, `discovery-tool-set.builder.ts`, `dotagents-filesystem-tools.data.ts`, `code.tools.ts` | Zero retorno silencioso `null` ou descarte `N-1` no `code_mode`; zero falha em `{ name: "execute_tools", args: { code } }` |
| **Track 3** | **D5** (3 skills de sistema injetáveis + auto-anexo por `stationKind` + ordem estática de prefixo + `list_skills`), **D4** (`<workspace_evidence>` com untracked + prioridade em `artifacts`), dedup `run_line` | `station-skills.seed.ts`, `core-skills.seed.ts`, `project-lilkagent.seed.service.ts`, `global-default-agent.seed.ts`, `dotagents-line-workflow.helper.ts`, `ai.adapter.ts`, `tool-discovery.service.ts`, `station-handoff-evidence.helper.ts`, `task-step-traversal.service.ts`, `harness-engineer.skill.ts` | Stations com skills injetadas sem onerar Step-1 do `lilkagent`; cache preservado entre retries; reviewers veem arquivos novos untracked |
| **Track 4** | **D6a** (guarda determinística de arquivos sujos pré-existentes), **D6d** (`defaultSkills` best-effort + projeção automática de `AGENT.md` em `applyHookPackBinding`) | `workspace-dirty-baseline.guard.ts`, `dotagents-agent-capability.service.ts`, `tool-set-builder.adapter.ts`, `scoped-lifecycle-sink.ts` | Zero reversão acidental de trabalho pré-existente; `create_agent({ hookPack })` vincula hooks de forma confiável |

---

## Detalhamento Técnico

### Track 1 — KV-Cache Imutável, `ToolLoopGuard` v2, Auto-Reparo & Telemetria
1. **`HistoryPruningProjectionService` (D1):**
   - Trocar o watermark de `estimatedTokensAfter` para `estimatedTokensBefore` (high-water mark não podado) e armazenar junto o plano congelado (`frozenOps`) no `watermarkCache`.
   - Durante a janela de histerese (`delta < 40_000`), reaplicar exatamente `frozenOps` para manter o prefixo **byte-a-byte imutável** (100% KV-cache hit!) até o crescimento real atingir `+40k`, quando um novo plano monotônico é consolidado.
   - Ajustar teto nativo para `min(Math.floor(contextWindow * 0.55), 200_000)` (evitando poda prematura a `64k` em janelas de `1M`).
2. **`ToolLoopGuard` v2 (D3):**
   - Manter ring buffer dos últimos `40` pares `(callFp, outputFp, isMutating)`.
   - Detectar ciclos de período `k = 2, 3, 4` com saídas repetidas (warn no 3º ciclo, short-circuit no 5º, stop limpo no 7º).
   - Watchdog de estagnação em janela deslizante (`<= 4` chamadas únicas em `20` passos com `>= 14` repetições e zero progresso mutante → aviso; `>= 28` em `32` → stop limpo).
3. **Auto-reparo transparente `repairToolCall` (D6b):**
   - Quando `tools` contém `execute_tools` e o modelo chama diretamente uma tool que não está no conjunto top-level (ex.: `list_lines`), encapsular automaticamente em `execute_tools({ name, args })`, mantendo Progressive Discovery e validação/permissões em `ToolDiscoveryService` intactas.
4. **Telemetria limpa de erros (D6e):**
   - Separar `commandExitNonZeroCount` (saídas `exitCode !== 0` de testes/compiladores TDD) de `harnessErrorCount` em `tool-execution-outcome.ts` e `trace-summary.ts` mantendo retrocompatibilidade de `toolErrorCount`.

### Track 2 — `code_mode` Seguro, Unwrap Aninhado & Ergonomia de Tools
1. **`CodeModeRunnerService` (D2):**
   - Rastrear promessas criadas por `tools.<name>(...)` e aguardar `Promise.allSettled` de quaisquer pendências ainda abertas ao fim da IIFE (adicionando nota orientando `await`+`return`), eliminando retorno silencioso `null`.
   - Acumular resultados das chamadas da IIFE e, quando `__value === undefined` e houver `> 1` chamadas, devolver todos os resultados em ordem em vez de descartar `N-1`.
2. **`DiscoveryToolSetBuilder` (D6b):**
   - Reconhecer e desembrulhar `{ name: "execute_tools", args: { code: "...", code_mode?: true } }` para execução em `code_mode`.
3. **Ergonomia de `filesystem` e `code` (D6c):**
   - `file_read_range` (`seedVersion: 6`): default `endLine = startLine + 399` quando omitido.
   - `file_replace_text` (`seedVersion: 6`): adicionar `anyOf: [{ required: ['search', 'replace'] }, { required: ['edits'] }]` mantendo `additionalProperties: false`.
   - `grep_search`: em `rg` exit `2` (`regex parse error`), reexecutar automaticamente com `--fixed-strings` e incluir nota sugerindo `file_find` / `glob` se o padrão parecer glob de arquivo.

### Track 3 — Skills Injetáveis de Station, Ordem Estática de Prefixo & `<workspace_evidence>` Completo
1. **3 Skills de Sistema Agnósticas de Domínio (`station-skills.seed.ts` + `core-skills.seed.ts`):**
   - `Lilka Station Implementer` (`lilka-station-implementer`), `Lilka Station Quality Reviewer` (`lilka-station-quality-reviewer`) e `Lilka Systematic Debugger` (`lilka-systematic-debugger`), cada uma com ~20–30 linhas (~350–450 tok).
   - Garantir que `ProjectLilkagentSeedService` e `GlobalDefaultAgentSeed` vinculem **somente `Lilka Harness Engineer`** ao `lilkagent` (`0` tokens extras no Step-1 do `lilkagent`).
   - Em `create_line_workflow` (`dotagents-line-workflow.helper.ts`), passar `defaultSkills: ['Lilka Station Quality Reviewer']` para agentes exclusivamente de `quality_gate` e `defaultSkills: ['Lilka Station Implementer']` para stations de trabalho quando `skills`/`skillIds` forem omitidos (opt-out explícito com `skills: []`).
   - Atualizar `harness-engineer.skill.ts` e `.agents/skills/lilka-harness-engineer/skill.md` documentando as 3 skills disponíveis.
2. **Ordem Estática-Antes-de-Dinâmico & Dedup `run_line` (`ai.adapter.ts`):**
   - Emitir `buildDirectSkillInstructionBlocks` e `a2uiGenerativeInstructionBlock` **antes** de `operational` (`<line_context>` dinâmico) para manter 100% de cache hit das skills entre retries de station.
   - Evitar emissão duplicada do evento terminal `action: "finished" | "failed"` em tools proxy streaming (`run_line`).
3. **`list_skills` para criadores de agentes (`tool-discovery.service.ts`):**
   - Expor skills disponíveis do catálogo (incluindo skills de sistema) quando `lilkagent` chama `list_skills({})` sem `scope`.
4. **`<workspace_evidence>` com Untracked & Prioridade em `artifacts` (`station-handoff-evidence.helper.ts` + `task-step-traversal.service.ts`):**
   - Incluir `git ls-files --others --exclude-standard`, priorizar arquivos citados em `handoffArtifacts` (diff para tracked + conteúdo limitado head+tail para novos arquivos untracked) e listar arquivos untracked novos de forma clara.

### Track 4 — Proteção de Workspace Pré-Existente & Hooks Confiáveis em Stations
1. **`workspace-dirty-baseline.guard.ts` + `tool-set-builder.adapter.ts` (D6a):**
   - Capturar snapshot único de arquivos sujos/untracked (`git status --porcelain`) no início do turno; bloquear `run_shell` (`git restore`/`git checkout`/`git reset --hard`/`git clean`/`rm`) e `file_delete` que alvejem arquivos pré-existentes de trabalho anterior (salvo quando o pedido do usuário solicitar explicitamente reversão/deleção), ativo tanto em chamadas diretas quanto em `code_mode` (inclusive com `--no-hooks`).
2. **`DotAgentsAgentCapabilityService` (D6d):**
   - Suportar `defaultSkills?: string[]` (resolução best-effort que ignora silenciosamente skills não semeadas em testes isolados, preservando validação estrita para `skills`/`skillIds` explícitos).
   - Em `applyHookPackBinding`, projetar `AGENT.md` no diretório do agente antes de chamar `writeAgentBindings` caso ainda não exista, eliminando `AGENT_MD_NOT_FOUND` silencioso.

---

## Critérios de Validação
1. `tsc --noEmit` (0 erros), Biome (0 erros), `check:runtime-policy`, `knip`, `depcruise` e Fallow/NestJS Doctor (**0 novas violações** em todos os arquivos tocados).
2. 100% dos testes unitários e de integração dos módulos tocados + novos testes de regressão cobrindo D1–D6.
3. Rebuild & smoke test dos runtimes CLI macOS (`dist-lilka-cli`) e Linux x64 (`lilka-cli-linux-x64.tar.gz`) + rodada empírica de confirmação (`weak` + `workhorse` + Harbor `fix-ocaml-gc`).
