# Profiling Técnico — Ergonomia do Harness Lilka, Code Mode, Descoberta, Timeouts, Espera de Lines e Loop Guards

> **Slug:** `lilka-harness-friction-and-ergonomics`
> **Data:** 2026-12-23
> **Objetivo:** Mapear com precisão de `arquivo:linha` e evidência direta nos traces reais (`pareto-hard-stateful-01`, `hard-bench-10`, `hard-bench-11`) todas as causas raiz que derrubam a nota final do `lilkagent` (`lilka-meta`) em modelos `weak`, `workhorse` e `frontier`, preparando o plano de correções antes da próxima rodada (sem limites artificiais de tempo/custo e com Harbor 0.31.0 via Colima).
> **Premissas definidas:**
> 1. Remover ou elevar drasticamente limites artificiais de tempo/custo (benchmarks, CLI, Code Mode, `run_shell`, `wait_for_task` e configurações internas do Lilka) para medir a **nota final real**.
> 2. **Não re-rodar harnesses concorrentes:** manter os 12 baselines já validados em `test/benchmarks/baselines/hard-stateful/` e, no Harbor 0.31.0 via Colima, comparar com leaderboards públicos oficiais quando rodarmos splits completos.

---

## Resumo Executivo dos Achados (Ordenado por Impacto na Nota Final)

| # | Severidade | Frente | Sintoma Observado nos Traces | Causa Raiz Exata no Código |
|---|---|---|---|---|
| **F1** | **P0 Blocker** | Hook padrão RTK em `run_shell` | `weak` H3 executou `bun test test/baseline.test.ts` **301 vezes seguidas** (11,5M tokens), recebendo `"[object Object]"` em TODA chamada `execute_tool({ name: "run_shell" })` | `project-hook-defaults.service.ts:181-192` + `hook-lifecycle-action.executor.ts:249-273`: hook `lilkagent-rtk-tool-default` (ativo mesmo com `--no-hooks`) interpola `{{tool.output}}` sobre o objeto `{ output, stdout, stderr, exitCode }` do `run_shell` → `"[object Object]"` e sobrescreve a saída inteira via `tool.output.patch` |
| **F2** | **P0 Blocker** | Truncamento de `search_tools("*")` + bloat de `create_hook` | `frontier` (`gemini-3.1-pro`) recebeu `{"truncated":true,"originalBytes":41112,"keptBytes":28339}` começando em `add_knowledge_source`, não viu `list_lines`/`create_line` e fez **bypass de Line em 6/6 tarefas** (`20/24` ocultos vs `24/25` no Flash com Line) | `tool-search.engine.ts:72,539-577` (ordenação alfabética pura + sem paginação `offset`/`cursor`) + `dotagents-script-tools.seed.ts:4889-4906` (`jsonSchemaToZodExpr` faz inline recursivo de `$defs`, inflando `create_hook` para **23.779 B = 58,8%** da resposta) + `tool-output-pruner.ts:1` (`36 KB` hard slice) |
| **F3** | **P0 Blocker** | Grupo `'code'` excluído + colisão de `git_workspace` + nomes fantasmas | `Permission denied for tool "grep_search"` em H2–H6 (`workhorse`), `file_edit_range`/`ast_edit` negados ao `lilkagent`, e `search_tools("edit")` devolve `edit_file[git_workspace]` #1 que falha em repos locais | `workspace-tools-permissions.seed.ts:28-41` omite `'code'` de `PERMISSION_TOOL_GROUPS` (negando 10 tools que o próprio prompt manda usar) e mantém os 12 clones remotos de `git_workspace`; `run_shell` está em `group: 'system'` em vez de `'shell'`; prompts/skills citam slugs aposentados/errados (`list_providers`, `list_agencies`, `send_task` via `execute_tool`, `spawn_subagent` no depth 0) |
| **F4** | **P0 Blocker** | Timeouts artificiais & falta de espera determinística da Line | No `workhorse`, `H3`, `H5` e `H6` foram cancelados aos **480s** no meio do rework mesmo já passando **24/25 testes ocultos**; `wait_for_task` acordou 3× aos **120s** com `success: true` | Runner `--timeout-ms 480000`; `wait_for_task` padrão **120s** / teto **600s** retornando `success: true` em timeout e sem streaming (`dotagents-task-capability.service.ts:159-175`); `execute` teto **300s**; `run_shell` teto **120s**; `spawn_subagent` teto **120s / 8 steps**; `UserSettingsEntity.defaultTimeout` força **120s**; `cli/executors.ts:471` abandona Line se chat sair antes |
| **F5** | **P1 Crítico** | Atrito no Code Mode (`execute`) + retornos heterogêneos não documentados | `frontier` e `weak` tiveram **8%–15% de erro de tool** (vs **0,0%** nos 5 peers): `ENOENT: scandir 'src'`, `Cannot find module './src/ledger'`, `files.filter is not a function`, `diff.substring is not a function`; `weak` H6 escapou de `/tmp/lilka-code-mode-*` e listou outros repos em `../` | `code-mode-runner.service.ts:70-85,392-413` roda em `cwd: /tmp/...` (quebrando caminhos relativos) mas libera `node:fs`/`node:child_process`/`bun` (zero isolamento real); `file_list` devolve texto `ls -la` falso; `git_*`/`shell_*` devolvem objeto sem documentar; `search_tools` devolve Array OU Objeto; `toolFailureMessage` descarta `code`/`nextStep`/`details`; multi-line `import` quebra `prepareCodeModeSource` |
| **F6** | **P1 Crítico** | Ausência total de Doom-Loop / Repeated-Error Guard | `weak` H3 rodou **301×** o mesmo comando e `weak` H6 rodou **111×** `execute` em loop sem nenhuma intervenção até o timeout externo | `ai-stream.mapper.ts:232-279` só tem `stepCountIs(1_000)` e parada em 70% da janela de contexto (zero fingerprinting de chamadas idênticas ou streak de erros consecutivos) |

---

## Frente 1 — Auditoria Completa de Nomes de Tools, Permissões e Validação de `create_agent`

### 1.1 Inventário do Catálogo
- Total registrado no bootstrap (`tool-bootstrap.service.ts:20-29`): **324** entradas em `ToolRegistry` (15 em `ToolRegistryAdapter`, 1 em `LilkaToolsOrchestrator`, 308 em `DOTAGENTS_SCRIPT_TOOLS`) + **5** capacidades dinâmicas de `agency-runtime` (`agency-runtime-capabilities.ts:21-99`: `send_task`, `post_task_comment`, `list_task_comments`, `list_past_steps`, `read_past_steps`).
- **Total visto pelo `lilkagent` de projeto (CLI/headless):** **228** tools proxied no `search_tools` + 3 top-level (`execute`, `search_tools`, `execute_tool`) = **231** chamáveis (276 no desktop com Work Browser; 309 no global).

### 1.2 Erro Crítico de Permissão: Grupo `'code'` Ausente no `lilkagent` de Projeto
- **Onde está:** `src/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed.ts:28-41,80-85`.
- `PERMISSION_TOOL_GROUPS` inclui 11 grupos (`workspace`, `harness-control`, `skills`, `ai`, `filesystem`, `shell`, `system`, `git`, `git_workspace`, `lsp`, `code_mode`) e **omite `'code'`**.
- **Consequência direta:** as 10 tools de `'code'` (`grep_search`, `file_edit_range`, `ast_edit`, `ast_grep`, `extract_symbols`, `class_diagram`, `project_structure`, `run_js`, `run_python`, `render_html`) existem no SQLite, mas são **negadas** ao `lilkagent` de projeto — contradizendo:
  - `src/server/lilka/agents/outbound/seed/agent-system.prompts.ts:26` (*"prefer `ast_edit` → `file_edit_range` → `file_replace_text` → `file_write`; prefer `grep_search` over shell grep"*),
  - `src/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data.ts:304,373,503` (descrições de `file_write`, `file_replace_text` e `file_search` recomendando `file_edit_range`, `ast_edit` e `grep_search`).
- **Evidência nos traces:** `Permission denied for tool "grep_search"` em `workhorse` H4, H5, H6 (`hard-bench-11` e `pareto-hard-stateful-01`).

### 1.3 Poluição e Colisão de Namespace com `git_workspace`
- **Onde está:** `workspace-tools-permissions.seed.ts:34` + `dotagents-git-workspace-tools.data.ts:12-185` + `remote-git-branch.service.ts:724`.
- As 12 tools de `git_workspace` (`read_file`, `write_file`, `edit_file`, `delete_file`, `list_files`, `search_code`, `run_command`, etc.) exigem uma branch remota selecionada via `use_branch` e **sempre falham** em workspaces locais com `"No active branch selected yet. Call use_branch({ branch }) first"`.
- Pior: no `search_tools`, elas **superam no ranking** as tools locais equivalentes (`search_tools("edit")` retorna `edit_file[git_workspace]` em #1; `search_tools("search")` retorna `search_code[git_workspace]` em #2 empurrando `file_search` para fora do top 6).

### 1.4 Tabela Completa de Divergências de Nomes, Parâmetros e Contratos em Prompts/Skills/Código

| Arquivo:Linha | Referência Atual | Problema Exato | Alinhamento Necessário |
|---|---|---|---|
| `.agents/skills/lilka-harness-engineer/SKILL.md:12` e `src/server/shared/constants/lilkagent.constants.ts:31` | `list_providers` | **Não existe** | Trocar para `list_model_providers` (`dotagents-script-tools.seed.ts:3173`) |
| `.agents/skills/lilka-agent-agency-architect/SKILL.md:10,14,17-21` | `list_agencies`, `list_steps`, `create_agency`, `create_step`, `update_step`, `update_agency`; params `subAgencyId`, `allowedNextStepIds`, `stepKind`, `entryStepId` | **Slugs aposentados e params obsoletos** (nenhum alias existe para `subAgencyId`/`allowedNextStepIds`/`stepKind`) | Migrar 100% para `list_lines`, `list_stations`, `create_line`, `create_station`, `update_station`, `update_line` e params `subLineId`, `allowedNextStationIds`, `stationKind`, `entryStationId` |
| `src/server/lilka/messages/domain/services/instruction-context.ts:47` | `(call wait_for_task/send_task/spawn_subagent* via execute_tool outside execute)` | **Errado para `send_task`** (exposto diretamente no topo apenas em estações de Line; via `execute_tool` falha com `Tool "send_task" not found`) | Corrigir instrução: `send_task` direto fora de `execute` apenas em estações de Line |
| `harness-engineer.skill.ts:15,115`, `agent-system.prompts.ts:24`, `SKILL.md:11`, `instruction-context.ts:47` | `spawn_subagent` anunciado ao `lilkagent` raiz | **Bloqueado em depth 0** (`message-generation.type.ts:668`: exige `depth > 0`); só `spawn_subagent_team` existe no raiz; enquanto `submit_result` vaza no raiz (`:675`) | Alinhar documentação e exposição de depth 0 (remover `submit_result` do raiz; esclarecer `spawn_subagent_team` vs `spawn_subagent`) |
| `agent-system.prompts.ts:9-10,17,24`, `harness-engineer.skill.ts:15` | `await_process`, `check_process` | Estão em `NON_SELECTABLE_TOOL_NAMES` (`capability-permission-policy.helpers.ts:11-12`), nunca concedidos ao `lilkagent` e não auto-injetados | Auto-injetar quando modo ASYNC estiver ativo ou remover do prompt quando indisponíveis |
| `dotagents-shell-tools.data.ts:152` | `run_shell` em `pack: 'system'` | `search_tools({ query: "group:shell" })` não retorna `run_shell` | Mover `run_shell` para `group: 'shell'` (ou indexar alias de grupo) |
| `agency-runtime-capabilities.ts:43` vs `dotagents-script-tools.seed.ts:4144` | `post_task_comment` (singular) vs `post_task_comments` (plural) | Split singular/plural entre runtime de Line e `workspace`, enquanto `list_task_comments` colide com o mesmo nome e schemas diferentes | Padronizar nomes/aliases e documentar escopo claramente |
| `src/server/lilka/tools/domain/services/tool-search.engine.ts:157,169` | `list_agencies`, `git_branch` em `CURATED_TOOL_TAGS` | Chaves mortas (nunca casam com `list_lines` nem `git_branch_*`) | Atualizar tags curadas para `list_lines`, `get_line`, `list_stations`, `update_station`, `file_search`, `file_list`, `file_read_range`, `file_diff`, `git_branch_*` e grupos faltantes |
| `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts:49-61` | 10 nomes antigos de memória (`query_memories`, `search_memories`, `create_memory`, etc.) | Slugs mortos (substituídos por `memory_retrieve`/`memory_catalog`/`memory_maintain`/`memory_*`) | Limpar lista legada |
| `src/server/lilka/projects/domain/use-cases/create-project.use-case.ts:85-90` | Criação de projeto sem `WorkspaceToolsPermissionsSeed` | Apenas CLI chama `seedPermissions()` manualmente; criação via tool/desktop deixa `lilkagent` sem permissões até próximo bootstrap | Garantir seeding completo na criação de projeto |

### 1.5 Falhas na Validação de `create_agent` e `update_agent`
- **Onde está:** `src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts:3948-4031` + `src/server/lilka/tools/application/services/dotagents-agent-capability.service.ts:154-173,202-333`.
- **Gaps encontrados:**
  1. **Descarte silencioso de campos documentados nas skills:** `harness-engineer.skill.ts:31-35` e `agent-system.prompts.ts:35` mandam configurar `temperature`, `skills`, `hookPack`, `injectProjectMemory`, `injectUserMemory`, `injectKnowledgeContext` e `injectSkillMarkdown` no `create_agent`/`update_agent`. **Nenhum desses campos existe no schema** e como falta `additionalProperties: false`, o Ajv aceita e `buildCreateAgentPayload` (`:202-239`) **descarta tudo silenciosamente**!
  2. **Sem suporte a MCPs em `toolIds`:** `ToolMetadataSyncSeed` exclui `group === 'mcp'` do SQLite e `create_agent` não tem `mcpIds`; passar qualquer tool MCP em `toolIds` falha com `Unknown tool`, contradizendo a skill (`harness-engineer.skill.ts:31`).
  3. **Validação pobre de slugs inválidos (`:289-307`):** falha apenas no 1º slug inválido, sem listar todos os inválidos nem sugerir slugs similares (`suggestSimilarTools`), e o erro `"Unknown tool"` é classificado como `WORKSPACE_TOOL_EXECUTION_ERROR` genérico.
  4. **Contagem distorcida de `.agents/tools/`:** `.agents/tools/` customizadas são ignoradas silenciosamente (`continue` na linha 302) e não aparecem em `grantedToolCount`, além de serem montadas implicitamente até em agentes read-only (`tool-set-builder.adapter.ts:355-395`).

---

## Frente 2 — Truncamento de `search_tools`, Bloat de Schemas e Ergonomia de Descoberta

### 2.1 Rastreio Exato do Truncamento `41.112 B → 28.339 B`
Verificado byte-a-byte no pipeline real de execução:
1. `search_tools({ query: "*", include_schema: true })` entra em `tool-search.engine.ts:567-592` → `isListAll: true` → ordena **alfabeticamente** os 228 tools (`add_knowledge_source` em #1) e corta nos 20 primeiros (`DEFAULT_SEARCH_LIMIT = 20`, `:72`).
2. O item #14 é **`create_hook`** (`dotagents-hook-tools.data.ts:22-25,48`). Seu JSON Schema original tem 13.286 B com `$defs`/`$ref`, mas `jsonSchemaToZodExpr()` (`dotagents-script-tools.seed.ts:4889-4906`) faz **inline recursivo de todos os `$ref`** ao gerar o arquivo Zod; em runtime, `z.toJSONSchema()` expande **`create_hook` para 23.779 B** (**58,8%** de toda a resposta de 20 tools!). Os 5 tools de legacy hooks juntos somam **~120 KB** — até `search_tools({ query: "group:harness-control", include_schema: true })` estoura 36 KB e trunca!
3. `pruneToolOutput` (`tool-output-pruner.ts:1,113-151`) impõe `DEFAULT_TOOL_OUTPUT_MAX_BYTES = 36_000` (acoplado ao limite duro de **64 KB** por parte em `JournalPartBuffer`, `journal-part-buffer.ts:36,55,114`), fatiando o JSON no meio da string escapada → `originalBytes: 41112, keptBytes: 28339` (`previewHead` + `previewTail` inparseáveis).
4. **Consequência observada no `frontier` (`gemini-3.1-pro`):** `list_lines`, `create_line`, `create_station`, `file_read` e `run_shell` sumiram do retorno truncado; o modelo ignorou Lines em **6/6 tarefas**.

### 2.2 Outros Gaps de Descoberta em `search_tools`
- **Sem paginação (`offset` / `cursor`):** `MAX_SEARCH_LIMIT = 100` (`tool-search.engine.ts:73`), tornando os tools #101..#228 (ou #306) **estritamente inalcançáveis** via `query: "*"`! Mesmo `group:harness-control` (74) e `group:workspace` (67) retornam `hasMore: true` sem mecanismo para pedir a página 2.
- **Quebra de `group:` no contexto de execução (`ai.adapter.ts:358-362`):** injeta `group.name` com espaços (`"Harness Control"`, `"Git Workspace"`, `"Code Mode"`) em `discoverableToolGroups`, mas `DIRECTIVE_PATTERN = /(?:^|\s)(group|pack|tag|name|mcp):([^\s]+)/gi` (`tool-search.engine.ts:78`) quebra no espaço → `group:Git Workspace` retorna **0 resultados**!
- **Retorno polimórfico (`discovery-tool-set.builder.ts:547-567`):** retorna `Array` quando `!hasMore && !error` e `{ tools, total, hasMore, matchMode }` quando `hasMore || error` — armadilha constante dentro do Code Mode (`execute`).
- **Divergência entre AI SDK e journal/Code Mode:** `tools.search_tools` (`discovery-tool-set.builder.ts:473-482`) não define `toModelOutput`, enquanto `pruneToolResultChunk` (`generate-conversation-stream.use-case.ts:1037`) e `CodeModeRunnerService` (`code-mode-runner.service.ts:381`) truncam sempre em 36 KB.
- **Sem resumo de grupos, sem modo assinatura compacta e sem batch lookup por nome:** não existe `names: string[]` nem modo `compact` (tipo `parameterHints` do `list_tools`, `dotagents-agent-capability.service.ts:386-394`) ou orçamento de bytes consciente dentro do próprio `search_tools` para **nunca truncar no meio de um JSON**.
- **Ordenação cega em `*`:** coloca `add_knowledge_source` e `cloud_admin` antes de `file_read`, `file_write`, `run_shell`, `git_status`, `list_lines`, `create_task`.

---

## Frente 3 — Auditoria Profunda de Code Mode (`execute`), Contratos de Retorno e Comparação Externa

### 3.1 Bug Crítico do Hook Padrão `rtk_filter_text` sobre `run_shell`
- **Onde está:** `src/server/lilka/hooks/domain/services/project-hook-defaults.service.ts:181-192,406` + `src/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor.ts:249-275`.
- **Mecanismo exato:**
  1. `ensureForLilkagent` cria `lilkagent-rtk-tool-default` (`event: 'tool_calling_after'`, `condition: tool.name === 'run_shell'`, `inputTemplate: '{"text":"{{tool.output}}"}'`).
  2. `--no-hooks` (`LILKA_DISABLE_DEFAULT_HOOKS=true`) só desabilita `DEFAULT_BACKGROUND_LLM_HOOK_SOURCE_KINDS`, deixando `lilkagent-rtk-tool-default` **ativo**.
  3. `run_shell` retorna `{ output, stdout, stderr, exitCode, signal, timedOut }`; `resolveHookTemplate` interpola `{{tool.output}}` como `"[object Object]"`.
  4. `rtk_filter_text({ text: "[object Object]" })` devolve `{ output: "[object Object]" }`, e a linha 272 aplica `tool.output.patch` (`path: '/output', value: "[object Object]"`), **apagando 100% do `stdout`, `stderr`, `output` e `exitCode`** em toda chamada `execute_tool({ name: "run_shell" })`!
- **Por que `await tools.run_shell(...)` dentro de `execute` não quebrava?** Porque chamadas aninhadas no Code Mode vão direto ao `ToolDiscoveryService.execute` sem passar pelo `ToolSetBuilderAdapter.withNativeLifecycle`!

### 3.2 Atritos Internos do `CodeModeRunnerService` (`execute`)
- **Onde está:** `src/server/lilka/tools/application/services/code-mode-runner.service.ts` + `dotagents-code-mode-capability.service.ts:1-38`.
- **Lista de atritos comprovados em código e traces:**
  1. **`cwd: /tmp/lilka-code-mode-XXX` sem isolamento real:** `DotAgentsCodeModeCapabilityService` não passa `workspacePath` (`ToolExecutionScope` já tem!). O subprocesso Bun roda em `/tmp/lilka-code-mode-XXX`, quebrando todo `fs.readFileSync('src/...')`, `Bun.file(...)`, `require('./...')` e `import('./...')` (`ENOENT` em `weak` H6 e `frontier` H3/H4/H6). Ao mesmo tempo, `ALLOWED_HOISTED_MODULES` (`:392-413`) libera `fs`, `fs/promises`, `child_process`, `bun` e **qualquer `node:*`** — ou seja, **zero sandbox real** (`weak` H6 executou `child_process.spawnSync('find', ['..'])` e leu outros repositórios de benchmark em `/var/folders/.../T/`!).
  2. **Multi-line static imports quebram:** `prepareCodeModeSource` (`:430`) testa `STATIC_IMPORT_LINE_RE` linha a linha, então `import {\n  readFile\n} from 'node:fs/promises';` cai dentro da função `async () => { ... }` → `SyntaxError`.
  3. **`tools` Proxy cego e sem tipos:** `Object.keys(tools)` retorna `[]`; `typeof tools.inexistente` é `'function'`; argumentos posicionais (`tools.file_read('src/dag.ts')`) são silenciosamente virados em `{}` por `recordOf(item.args)` (`:303-305`).
  4. **Erros mutilados (`toolFailureMessage`, `:308-319`):** quando `record.success === false`, descarta `code`, `cause`, `nextStep` e `details`; omite `'hint'` de `TOOL_FAILURE_ENVELOPE_KEYS` (respostas de erro do Work Browser resolvem como sucesso); `ast_edit`/`ast_grep` devolvem string `"Error: ..."` que resolve como sucesso.
  5. **Semântica confusa de `console.log` vs `return` (`:365-376`):** `console.log` sem `return` apaga `lastToolResult`; `console.log` com `return` descarta todos os logs do retorno ao modelo (ao contrário do `WorkBrowserExecuteRunnerService:211-223`, que retorna `{ result, logs }`).
  6. **Stack traces deslocadas:** `runnerSource()` injeta ~83 linhas antes do código do modelo; erros citam `/tmp/lilka-code-mode-XXX/main.ts:95` com número de linha errado.
  7. **Duplo spawn de subprocesso:** cada chamada `tools.file_read` / `tools.git_status` / `tools.run_shell` dentro do subprocesso `execute` spawna **outro** subprocesso Bun via `DotAgentsScriptRunnerService` (`dotagents-script-runner.service.ts:273`) + IPC JSON.
  8. **Teto apertado de saída final (`36 KB`) e substituição silenciosa em `6 MB`:** `MAX_FINAL_RESULT_BYTES = 36_000` (acoplado ao `JournalPartBuffer` 64 KB); `MAX_TOOL_RESULT_BYTES = 6 MB` usa `.slice(0, maxBytes)` em UTF-16 e substitui o tipo esperado por `{ __truncated: true }`.

### 3.3 Contratos de Retorno e Parâmetros Inconsistentes Entre Tools Irmãs

| Tool(s) | Retorno Real | Inconsistência / Erro Real Observado |
|---|---|---|
| `file_list` (`dotagents-filesystem-tools.data.ts:267`) | `string` — `ls -la` sintético (`drwxr-xr-x 1 user group ...`), não ordenado | Modelos assumem `string[]` → `files.filter is not a function`, `tests.some is not a function` (`frontier` H4/H5). Duplicata de `dir_list`. |
| `git_status`, `git_diff`, `git_log` (+21 `git_*`) e 10 `shell_*` | **Objeto** `{ output, stdout, stderr, exitCode, signal, timedOut }` | **Nenhuma descrição** dos 24 `git_*` nem dos 10 `shell_*` informa que retorna objeto! → `diff.substring is not a function` (`workhorse` H4). `git_diff` também não aceita filtro `path`. |
| `file_search` (`:500`) vs `grep_search` (`code.tools.ts:164`) | `file_search`: só paths absolutos ou `'No matches for ...'`; `grep_search`: `absPath:line: trimmed` ou `'No results found.'` | Sentinels em prosa em vez de estrutura; `grep_search` usa `dirPath` (vs `path` em `file_search` vs `cwd` em `find_project_folders`) e passa `--no-ignore --hidden` no `rg`. |
| `file_read_range` vs `file_edit_range` | `string` sem números de linha | Params divergentes: `start`/`end` vs `startLine`/`endLine`; `file_edit_range` com `content: ""` insere linha em branco em vez de remover. |
| `file_replace_text` | `string` (`Replaced N occurrence(s)...`) | Sempre substitui **todas** as ocorrências sem flag `replaceAll` / checagem de unicidade. |
| `create_line` vs `create_agent`/`create_station`/`create_task` | `create_line`: `{ id, name }`; demais: `{ success: true, entity, action, id, ... }` | Envelope inconsistente; `create_line` não devolve IDs das estações terminais (`Completed`/`Failed`), obrigando round-trip extra em `list_stations`. |
| `create_task` / `get_task` / `wait_for_task` / `list_task_comments` | `create_task` retorna `id`; `get_task` recebe `id`; `wait_for_task` e `list_task_comments` exigem `taskId` | Troca constante `id` vs `taskId`; `get_task` promete `"logs"` e `"error messages"` na descrição mas não retorna nenhum dos dois e omite `stepExecutions`/`terminalOutcome`; `wait_for_task` retorna **`success: true`** mesmo quando `timedOut: true` ou `status: 'failed'`! |
| `list_stations` vs `create_station` | `list_stations` retorna `subAgencyId`/`subAgencyName` (sem `subLineId`); `create_station` recebe `subLineId` | Deriva de nomenclatura `agency`/`step` vs `line`/`station`. |
| `search_tools` vs `list_tools` | `search_tools`: Array OU Objeto + `include_schema` (snake_case); `list_tools`: sempre Objeto + `includeParameterSchema` (camelCase) | Força normalização defensiva em todo snippet. |

### 3.4 Comparação com Outros Harnesses e Code Modes (Cloudflare, Anthropic PTC, DSH, Claude Code, Goose, OpenCode)

| Dimensão | Cloudflare Code Mode / Anthropic PTC | DSH / Claude Code / Goose / OpenCode | Lilka Atual (`execute` + Progressive Discovery) | Oportunidade para o Lilka |
|---|---|---|---|---|
| **Definição das APIs para o modelo** | Declarações **TypeScript (`.d.ts`) com tipos de entrada E retorno + JSDoc** (muito mais denso e nativo para LLMs do que JSON Schema cru) | 5–12 tools diretas, schemas mínimos e contratos 100% previsíveis (`0,0%` tool error) | JSON Schema cru (inflado até 24 KB por tool), **sem tipo de retorno** na maioria das descrições | Gerar assinaturas TypeScript compactas (`fn(args: {...}): Promise<ReturnType>`) em `search_tools` / stubs dentro do `execute`, reduzindo bytes em ~5× e zerando `TypeError` |
| **Execução / `cwd` / Sandbox** | Sandbox real (V8 isolate / container sem `child_process` nem `fs` livre, acesso exclusivo via RPC tipado) | Execução direta na raiz do workspace (`cwd = repoRoot`) | Pior dos dois mundos: `cwd = /tmp/...` quebra caminhos relativos, mas `fs` e `child_process` ficam abertos permitindo escape para `/tmp/..` | Definir decisão clara: ou (a) rodar `execute` com `cwd = workspaceRoot` (respeitando política de caminho) + expor `WORKSPACE_ROOT` e manter `tools.*` como helpers de alto nível, ou (b) sandbox real bloqueando `fs`/`child_process` cru e forçando 100% via `tools.*` tipados com contratos estruturados |
| **Saídas e Logs** | Retorno estruturado preservando logs e erros tipados com stack limpa | Saídas diretas de texto/JSON concisas | `36 KB` truncando JSON no meio, `console.log` conflitando com `return`, stack deslocada em `/tmp/main.ts` | Preservar `{ result, logs }` opcionalmente, corrigir offset de linha na stack, elevar/ajustar limite de saída e preservar `code`/`nextStep`/`details` nos erros |
| **Acesso a ferramentas core** | Descoberta rápida + chamadas compostas sem round-trip extra | Acesso imediato a `Read`/`Edit`/`Grep`/`Glob`/`Bash` sem erro de permissão | `'code'` negado ao `lilkagent`, `git_workspace` poluindo busca, `run_shell` em `system`, `rtk` hook quebrando `run_shell` | Restaurar `'code'`, isolar `git_workspace` só quando há branch remota ativa, corrigir `rtk` hook e unificar contratos de retorno |

---

## Frente 4 — Inventário Completo de Timeouts, Tetos de Steps e Limites de Custo

### 4.1 Camada de Benchmarks & CLI

| Camada / Arquivo | Símbolo | Valor Atual | Ação Recomendada (Sem Limitadores Artificiais) |
|---|---|---|---|
| `test/benchmarks/adapters/multi-harness-runner.ts:132,236` | `DEFAULT_TIMEOUT_MS` / `--timeout-ms` | `300_000ms` (rodamos com `480_000ms`), `+30s` grace no Lilka | Permitir `--timeout-ms 0` (sem limite) ou elevar default para `1_800_000ms`+ (30 min) para avaliação pura de nota final |
| `test/benchmarks/pareto/run-pareto-matrix.ts:129-133,435` | `maxUsdTotal`, `maxUsdPerCell`, `timeoutMs` | `$150` / `$25` fallback; `900s`; `executeHarborCell` (`:326`) não repassa `--timeout-ms` | Suportar `--no-budget-limit` / `--max-usd 0` (ilimitado) e repassar timeouts no Harbor |
| `test/benchmarks/harbor/run-harbor-suite.ts:154,391` | `maxUsdTotal`, `timeoutMultiplier` | `$150` / `1.0` | Suportar `--max-usd-total 0` (ilimitado) e `--timeout-multiplier` configurável |
| `test/benchmarks/harbor/lilka_agent.py:519,742-747` | `timeout_sec` (inner vs outer) | `900s` inner **igual** a `900s` outer (**0s de grace!**) | Adicionar grace outer de `+45s` (`timeout_sec + 45`) para garantir flush do `/logs/agent/lilka-trace.json` |
| `src/cli/args.ts:37` | `--timeout` | `undefined` (sem limite por padrão) | Manter sem limite por padrão |
| `src/cli/commands/run/executors.ts:471-474` | `cancelActiveChildConversationTasks` | Só age em `timedOut \|\| cancelled`; se chat sair com Line rodando, abandona Line no shutdown | Aguardar/acoplar Line ao turno (Frente 5) |

### 4.2 Camada Interna do Lilka (Runtime, Streams, Tools, Subagents e Lines)

| Camada / Arquivo | Símbolo | Valor Atual | Problema / Oportunidade |
|---|---|---|---|
| `user-settings.entity.ts:38` + `get-or-create-default-user-settings.use-case.ts:25-27` | `defaultTimeout` | **`120_000ms`** (rebaixa legado `600_000` → `120_000`!) | Remover downgrade forçado e elevar default (ex.: `300_000ms`–`600_000ms`) para pensamentos longos e chamadas não-streaming (`generateText`) |
| `stream-idle-timeout.ts:5,23-31` | `DEFAULT_CLOUD_FIRST_CHUNK_TIMEOUT_MS` | `75_000ms` (SSE), `120_000ms` (next chunk / non-streaming) | Elevar para acompanhar `defaultTimeout` (ex.: `120s` 1º chunk / `300s`–`600s` idle), preservando pausa durante tools |
| `code-mode-runner.service.ts:20-21,25` | `DEFAULT_TIMEOUT_MS`, `MAX_TIMEOUT_MS`, `MAX_FINAL_RESULT_BYTES` | `120s` / **`300s`** / `36 KB` | Elevar exponencialmente timeouts do Code Mode (ex.: default `600s`, max `3_600s` ou configurável) e desacoplar/aumentar orçamento de resultado |
| `dotagents-shell-tools.data.ts:18` + `seed.ts:97` | `run_shell` `MAX_TIMEOUT_MS` & `MAX_OUTPUT` | **`120_000ms`** (hard cap) / `2M chars` | Elevar teto de `run_shell` (ex.: `600_000ms`–`1_800_000ms`, builds/compilações do Terminal-Bench como CompCert/SQLite passam de 2 min!) |
| `dotagents-script-runner.service.ts:29-31` | Script runner default / max | `60s` / `600s` | Elevar teto máximo para suportar scripts longos (ex.: `1_800s`+) |
| `dotagents-task-capability.service.ts:159-175` | `wait_for_task` `timeoutSeconds` | Default **`120s`**, teto **`600s`** | Remover teto artificial (ou `0`/omitido = esperar até terminal ou `abortSignal` do pai) |
| `background-process-registry.service.ts:29` + `seed.ts:2670` | `await_process` | **`120_000ms`** fixo e **ignora `abortSignal`** | Remover hardwire de 120s e propagar `context.abortSignal` |
| `subagent-executor.adapter.ts:87,577` | `spawn_subagent` timeout & steps | **120s wall-clock** + **`MAX_TOOL_STEPS = 8`** | Aumentar drasticamente (ex.: sem wall-clock de 120s + `MAX_TOOL_STEPS >= 50`–`100`) — 8 steps não bastam para tarefas reais |
| `ai-stream.mapper.ts:71,80,241` + `ai.adapter.ts:255` | `MAX_AGENT_STREAM_STEPS`, `CONTEXT_WINDOW_THRESHOLD`, `compressionEnabled` | `1_000` steps; para em **70%** do contexto; **`compressionEnabled = false` hardcoded** (`streamWithCompaction` tem 0 callers!) | Religar compactação mid-generation para tarefas longas não morrerem em 70% da janela |
| `task-step-traversal.service.ts:397,454-466` | `MaxVisitsPerStep` vs `quality_gate.maxRetries` | `MaxVisitsPerStep = 5` (conflita com `maxRetries` até `10`!) e **bypass-on-exhaustion** marca task como `completed`! | Alinhar `MaxVisitsPerStep >= maxRetries + 2`, corrigir off-by-one local vs cloud (`:455` vs `harness-traversal.engine.ts:99`) e tornar opcional/explícito falhar vs bypass ao esgotar retries |
| `journal-part-buffer.ts:36,55` | Limite por parte do journal | `65_536 B` (64 KB — força `tool-output-pruner.ts` a 36 KB) | Avaliar aumento seguro do limite por parte (ex.: 256 KB) combinado com respostas estruturadas sem truncamento cego |

---

## Frente 5 — Semântica de Espera da Line ("Line Como Subagent")

### 5.1 Por Que o Fluxo Atual `create_task` + `wait_for_task` Falha
1. **Dois passos desconexos e frágeis:** `create_task` (`create-task.use-case.ts:103`) dispara `executeTaskUseCase.execute(task.id)` fire-and-forget e retorna imediatamente `{ id }`. O `lilkagent` precisa lembrar de chamar `execute_tool({ name: "wait_for_task", args: { taskId: res.id, timeoutSeconds: 600 } })` em outro turno.
2. **Polling cego de 2s + timeout silencioso com `success: true`:** `wait_for_task` (`dotagents-task-capability.service.ts:58-72,159-175`) faz polling no SQLite a cada 2s (ignorando `TaskLiveEventService.subscribe`), tem default 120s / teto 600s, e **no timeout retorna `{ success: true, action: 'timed_out', timedOut: true }`** — sem cancelar a Line e sem streaming de progresso.
3. **Retorno incompleto para avaliação final:** nem `get_task` nem `wait_for_task` devolvem `stepExecutions`, `terminalOutcome`, `qualityGateBypasses` ou resumo dos comentários da revisão — forçando o `lilkagent` a re-ler todos os arquivos do repo após a Line terminar ou encerrar sem saber se houve bypass do `quality_gate`.
4. **Risco de saída prematura no CLI:** se o `lilkagent` encerrar seu turno após um `timed_out` (ou esquecer o `wait_for_task`), `src/cli/commands/run/executors.ts:471` encerra o processo e derruba o NestJS enquanto a Line ainda está editando arquivos.

### 5.2 Arquitetura Alvo (Usando Primitivos Já Existentes no Repositório)
O próprio CLI já implementa o acoplamento exato em `src/cli/commands/run/executors.ts:163-190`:
- Criar uma tool de primeira classe **`run_line`** (ou `create_task({ wait: true })` + refatorar `wait_for_task` para event-driven sem teto artificial de 120s/600s):
  1. Cria a task com `autoStart: false`, assina `TaskLiveEventService.subscribe(taskId, signal)` para emitir eventos de progresso das estações em streaming (como o `execute` já faz via `directExpose: true` / `async *execute`) e aguarda `ExecuteTaskUseCase.execute(taskId)` até estado terminal (`completed` | `failed` | `cancelled`).
  2. Mantém `StreamIdlePauseTracker` pausado durante toda a execução da Line (já funciona via `tool-call` → `tool-result`).
  3. Propaga `abortSignal` do turno pai diretamente para `TaskAbortRegistryService.abort(taskId)` + `CancelTaskUseCase.execute(taskId)` (zero tasks órfãs!).
  4. Retorna um relatório terminal rico: `{ success: status === 'completed' && qualityGateBypasses.length === 0, taskId, status, terminalOutcome, output, qualityGateBypasses, steps: [{ name, agentName, status, attempt, validation }], comments }`.
  5. **Resultado:** o `lilkagent` chama a Line exatamente como um subagent bloqueante — **não consegue concluir a resposta antes da Line terminar** e recebe todas as evidências de revisão e rework de volta para a avaliação final.

---

## Frente 6 — Ausência de Doom-Loop / Repeated-Error Guard

### 6.1 Evidência Real nos Traces
- **`weak` H3:** `301` chamadas idênticas de `execute_tool({ name: "run_shell", args: { command: "bun test test/baseline.test.ts" } })`, todas retornando `"[object Object]"` (11,5M input tokens desperdiçados).
- **`weak` H6:** `111` chamadas de `execute` repetindo `ENOENT: scandir 'src'` e escaneando `..` em `/var/folders/.../T/` (13,6M input tokens desperdiçados).
- **Código atual (`ai-stream.mapper.ts:232-279`, `tool-discovery.service.ts:127-237`):** **zero** proteção no loop generativo. `prepareStep` está desligado (`initialToolChoiceOnly: false` em `ai.adapter.ts:575`) e `stopWhen` só para no step **1.000** (até **4.000** com os 3 retries de task!) ou em **70%** de 1M de contexto.

### 6.2 Oportunidade de Design (Inspirado em OpenRouter SDK `doomLoop` / DSH `dsh-thinking-loop-guard`)
- **Tool-Call Fingerprinting por turno/run:** calcular hash determinístico de `(toolName, canonicalJson(args))` + assinatura normalizada de erro (ou saída idêntica vazia/`[object Object]`).
- **Escada de intervenção em 2 níveis (sem cortar trabalho legítimo):**
  1. **Aviso/Steer (ex.: 3ª chamada idêntica consecutiva ou 4 erros idênticos):** anexar no retorno da tool um aviso estruturado (`__loopWarning: "You invoked <tool> 3 times with identical arguments and got the same result/error. Stop repeating and change strategy or inspect schema via search_tools."`).
  2. **Circuit Breaker (ex.: 6ª repetição idêntica consecutiva):** bloquear a execução repetida retornando erro estruturado acionável (ou forçar encerramento limpo do loop via `stopWhen` na 8ª–10ª repetição consecutiva) sem matar a sessão inteira.

---

## Frente 7 — Prontidão do Harbor 0.31.0 via Colima

- **Runtime local:** `colima` instalado em `/opt/homebrew/bin/colima` e `harbor 0.31.0` instalado no PATH.
- **Requisitos operacionais para a próxima rodada no Harbor:**
  1. Iniciar instância Colima `aarch64` (`colima start --cpu 6 --memory 8 --disk 60 --arch aarch64`) e exportar `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock` (tanto no shell quanto no `run-harbor-suite.ts` quando `/var/run/docker.sock` não estiver ativo e o socket do Colima existir!).
  2. Gerar tarball nativo Linux `arm64` (`dist-lilka-cli-linux/lilka-cli-linux-arm64.tar.gz`) em container Linux no Colima para que `sqlite3`, `sqlite-vec-linux-arm64` e `harness-fs.node` rodem nativamente nos containers do Harbor.
  3. Adicionar grace buffer outer (`timeout_sec + 45`) em [lilka_agent.py](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/lilka_agent.py#L742-L747) e auto-detecção do socket do Colima em [run-harbor-suite.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/run-harbor-suite.ts#L155-L170).
  4. Para comparação contra leaderboards públicos **sem re-rodar concorrentes**, rodar o split completo oficial (ex.: `terminal-bench@2.0` completo) apenas em `lilka-meta` (e manter os 12 baselines já cacheados em `test/benchmarks/baselines/hard-stateful/` para `hard-stateful`).

---

## Mapa Consolidado de Prioridades para o Próximo `plan.md`

| Prioridade | Bloco de Trabalho | Efeito Direto Esperado |
|---|---|---|
| **P0** | Corrigir bug `"[object Object]"` no hook `lilkagent-rtk-tool-default` (`project-hook-defaults.service.ts` + `hook-lifecycle-action.executor.ts`) | Elimina corrupção total de `execute_tool(run_shell)` e o loop de 301 chamadas no `weak` |
| **P0** | Alinhar catálogo & permissões: restaurar `'code'` no `lilkagent`, isolar `git_workspace` a repos com branch remota, mover `run_shell` para `shell`, corrigir nomes fantasmas em skills/prompts/tags, suportar/validar campos de `create_agent` | Zera `Permission denied` (`grep_search`/`file_edit_range`/`ast_edit`), remove colisões de busca e alinha 100% prompts ↔ runtime |
| **P0** | Eliminar truncamento de `search_tools`: compactar schemas (`$defs` ou modo assinatura TS), adicionar paginação (`offset`/`limit`), ranking inteligente (core tools primeiro), corrigir `group:` slugs no contexto e unificar formato de retorno (sem Array-vs-Object) | Impede corte de `list_lines`/`create_line` no `frontier` (`gemini-3.1-pro`) e torna 100% do catálogo descobrível sem perda |
| **P0** | Line bloqueante/streaming (`run_line` / `create_task({ wait: true })` + `wait_for_task` event-driven sem teto artificial e `success: false` em falha/timeout) + remover/elevar timeouts artificiais (runner, `execute`, `run_shell`, `userSettings.defaultTimeout`, `spawn_subagent`, `MaxVisitsPerStep`) | Elimina mortes em 480s no meio do rework (`workhorse`: 24/25 ocultos → conversão real em `pass@1`) e acopla a Line ao `lilkagent` como subagent |
| **P1** | Ergonomia & segurança do Code Mode (`execute`): resolver `cwd`/isolamento coerente, multi-line imports, contratos de retorno estruturados/documentados (`file_list`, `git_*`, `shell_*`, `get_task`), `toolFailureMessage` completo, logs + `return`, stack com linha corrigida | Derruba taxa de erro de tool de 8%–15% para próximo de 0% (nível `claude-code`/`goose`) |
| **P1** | Doom-Loop / Repeated-Error Guard no `AiStreamMapper` + reativar compactação mid-generation | Impede modelos fracos de queimar centenas de chamadas repetidas e evita parada seca em 70% de contexto |
| **P2** | Setup Colima + tarball Linux `arm64` + grace outer em `lilka_agent.py` + suporte `--no-budget-limit` / `--timeout-ms 0` | Habilita execução limpa no Harbor 0.31.0 via Colima sem re-rodar concorrentes |
