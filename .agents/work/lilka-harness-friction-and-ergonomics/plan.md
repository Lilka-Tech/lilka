# Plano de Execução — Correção Estrutural do Harness Lilka, Code Mode, Descoberta, Lines e Harbor via Colima

> **Slug:** `lilka-harness-friction-and-ergonomics`
> **Profiling de base:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-friction-and-ergonomics/profiling.md)
> **Objetivo:** Eliminar todas as falhas mecânicas e de ergonomia que penalizam a nota final do `lilkagent` (`lilka-meta`), garantir isolamento estrito de visibilidade de permissões para todos os agentes, transformar a execução de Lines em uma espera determinística equivalente a subagent, remover limites artificiais de tempo/custo nas avaliações e viabilizar o Harbor 0.31.0 via Colima — **sem re-rodar harnesses concorrentes** (reaproveitando os baselines cacheados e leaderboards públicos).

---

## Princípios de Arquitetura desta Rodada

1. **Zero visibilidade sem permissão (para TODOS os agentes):** nenhum agente (`lilkagent`, estação de Line ou subagent) vê no prompt, no contexto de execução (`discoverableToolGroups`), em `search_tools` ou em dicas de erro qualquer tool/grupo que ele não tenha permissão efetiva para chamar.
2. **Sem hook padrão de RTK:** `lilkagent-rtk-tool-default` deixa de ser semeado automaticamente; filtragem RTK fica 100% opt-in caso o usuário configure um hook próprio.
3. **Code Mode (`execute`) orientado à composição de tools no workspace:** `execute` é o motor para encadear e paralelizar chamadas de tools autorizadas diretamente com `cwd` no workspace ativo, com contratos de retorno claros, tipagem legível e zero atrito evitável.
4. **Line bloqueante como subagent:** `lilkagent` dispara e aguarda a conclusão real da Line em um fluxo acoplado (`abortSignal`, streaming de progresso e resumo estruturado de estações/rework/bypasses) antes de fazer sua avaliação final.
5. **Avaliação pura de nota final:** remover/elevar exponencialmente limites artificiais de tempo e custo tanto no runtime interno do Lilka quanto nos runners de benchmark.

---

## Fase 1 — Limpeza do Hook Padrão RTK, Permissões Estritas e Alinhamento Total de Nomes (P0)

**Objetivo:** Zerar `Permission denied`, eliminar a corrupção `"[object Object]"` em `run_shell` e alinhar 100% prompts, skills, catálogo e `create_agent`.

### Ações Técnicas
1. **Remover hook padrão RTK e blindar interpolação de hooks customizados:**
   - [project-hook-defaults.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/domain/services/project-hook-defaults.service.ts): remover o seeding de `lilkagent-rtk-tool-default` em `ensureForLilkagent` e chamar `disableExistingDefaultDefinition` para desativar instâncias já semeadas em bancos existentes.
   - [hook-lifecycle-action.executor.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor.ts): corrigir `resolveHookTemplate` e `executeTool` (`:249-275`) para que, caso um usuário configure manualmente um hook `tool_calling_after` sobre uma tool que retorna objeto (`{ output, stdout, stderr, exitCode }`), `{{tool.output}}` extraia `.output` (ou JSON válido) em vez de `"[object Object]"` e o patch preserve os demais campos do objeto (`exitCode`, `stdout`, `stderr`).
2. **Corrigir permissões do `lilkagent` e garantir "zero tool visível sem acesso":**
   - [workspace-tools-permissions.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed.ts):
     - Incluir `'code'` em `PERMISSION_TOOL_GROUPS` (restaurando `grep_search`, `file_edit_range`, `ast_edit`, `ast_grep`, `extract_symbols`, `class_diagram`, `project_structure`, `run_js`, `run_python`, `render_html` para `lilkagent` de projeto).
     - Remover `'git_workspace'` das permissões padrão de projetos locais (habilitar apenas quando houver sessão/contexto de branch remota), eliminando as 12 tools clonadas que sempre falham localmente.
   - [create-project.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/projects/domain/use-cases/create-project.use-case.ts): garantir que o seeding completo de permissões do `lilkagent` ocorra na criação de projeto (não apenas no bootstrap/CLI).
   - [dotagents-shell-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-shell-tools.data.ts): mover `run_shell` para `pack: 'shell'` (em vez de `'system'`), mantendo tag `'system'` para compatibilidade de busca.
   - [ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts) e [instruction-context.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/instruction-context.ts):
     - Calcular `discoverableToolGroups` **exclusivamente a partir dos slugs (`group.slug`) das tools efetivamente presentes no catálogo proxied permitido daquele agente no turno atual** (nunca `group.name` com espaços, nunca grupos filtrados por depth/política ou vazios).
     - Filtrar dicas operacionais do contexto de execução pelas tools realmente presentes (ex.: só mencionar `execute`, `send_task` ou subagents se o agente de fato tiver acesso naquele turno).
   - [message-generation.type.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/types/message-generation.type.ts): bloquear `submit_result` em depth 0 (`isSubagentToolAvailable`) para que não vaze no catálogo raiz.
   - [tool-set-builder.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts): garantir que `.agents/tools/` só sejam injetadas em agentes com permissão compatível (sem expor tools de escrita para agentes read-only) e limpar a lista legada de nomes antigos de memória (`:49-61`).
3. **Alinhar 100% dos nomes em prompts, skills e tags curadas:**
   - Corrigir `instruction-context.ts:47` (`send_task` direto fora de `execute` apenas em estações de Line).
   - Corrigir `list_providers` → `list_model_providers` em [.agents/skills/lilka-harness-engineer/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/SKILL.md) e [lilkagent.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/lilkagent.constants.ts).
   - Migrar 100% [.agents/skills/lilka-agent-agency-architect/SKILL.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-agent-agency-architect/SKILL.md) de `list_agencies`/`create_agency`/`create_step`/`update_step`/`subAgencyId`/`allowedNextStepIds`/`stepKind` para `list_lines`/`create_line`/`create_station`/`update_station`/`subLineId`/`allowedNextStationIds`/`stationKind`.
   - Alinhar [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts) e [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) removendo referências a tools indisponíveis no depth 0 (`spawn_subagent`, `await_process`/`check_process` quando não habilitados) e alinhando `post_task_comment` vs `post_task_comments`.
   - Atualizar `CURATED_TOOL_TAGS` e `CURATED_GROUP_TAGS` em [tool-search.engine.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-search.engine.ts) removendo chaves mortas (`list_agencies`, `git_branch`) e cobrindo todas as tools/grupos ativos.
4. **Completar validação e cobertura de `create_agent` / `update_agent`:**
   - [dotagents-script-tools.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts) e [dotagents-agent-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-agent-capability.service.ts):
     - Adicionar suporte real no schema e payload a `temperature`, `skillIds`/`skills`, `hookPack`, `mcpIds`, `injectProjectMemory`, `injectUserMemory`, `injectKnowledgeContext` e `injectSkillMarkdown` (e definir `additionalProperties: false` para nunca descartar parâmetros silenciosamente).
     - Coletar **todos** os `toolIds` inválidos em uma única mensagem com sugestões fuzzy (`suggestSimilarTools`) e código `WORKSPACE_TOOL_NOT_FOUND`.

### Critérios de Validação (Fase 1)
- Teste unitário/integração garantindo que `ensureForLilkagent` não cria `lilkagent-rtk-tool-default` e desativa legados, e que `execute_tool({ name: "run_shell", args: { command: "echo ok" } })` devolve `{ output, stdout, stderr, exitCode: 0 }` íntegro (nunca `"[object Object]"`).
- Teste de invariante de catálogo: todo slug citado em `DEFAULT_SYSTEM_PROMPT`, `LILKA_HARNESS_ENGINEER_SKILL` e `discoverableToolGroups` do `lilkagent` existe e é efetivamente executável (zero `Permission denied` para `grep_search`, `file_edit_range`, `ast_edit`; zero `git_workspace` em projetos locais).
- Teste de `create_agent` validando `temperature`, `skills`, `hookPack`, `mcpIds` e erro agregado com sugestões fuzzy para `toolIds` inválidos.

---

## Fase 2 — `search_tools` Sem Truncamento, Paginação, Assinaturas Tipadas e Ranking Inteligente (P0)

**Objetivo:** Garantir que nenhuma chamada a `search_tools` (inclusive `query: "*"` com schemas) seja truncada no meio do JSON e que 100% do catálogo autorizado seja descobrível com mínimo de tokens.

### Ações Técnicas
1. **Eliminar bloat de 24 KB por schema (`create_hook` e legacy hooks):**
   - [dotagents-script-tools.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts) (`jsonSchemaToZodExpr`) e/ou [tool-search.engine.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-search.engine.ts): evitar expansão recursiva redundante de `$defs` e compactar schemas na serialização de descoberta (removendo chaves vazias e duplicações de sub-schemas).
2. **Paginação real, batch lookup e formato TypeScript compacto:**
   - [discovery-runtime.schemas.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/runtime/discovery-runtime.schemas.ts), [tool-search.engine.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-search.engine.ts), [discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts):
     - Adicionar `offset?: number`, `names?: string[]` (busca exata de N tools de uma vez) e `format?: 'summary' | 'typescript' | 'json_schema'` (com `include_schema: true` mantendo retrocompatibilidade e suportando assinaturas TypeScript compactas `fn(args: { ... }): Promise<ReturnType>` com JSDoc).
     - Remover o teto que deixava tools `#101..#306` inalcançáveis: suportar paginação completa via `offset` + `nextOffset` e sempre incluir resumo `groups: Record<string, number>` em listagens de catálogo (`*` / `""`).
     - Implementar **orçamento consciente de bytes por item completo** dentro de `searchToolCatalog`: antes de adicionar o próximo item, verificar o tamanho serializado; ao atingir o teto seguro do envelope, fechar o array limpo com `hasMore: true, nextOffset` — **zero truncamento bruto de string JSON**.
3. **Retorno consistente e ranking orientado a engenharia:**
   - [discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts): padronizar `runSearch` para retornar **sempre** `{ tools, total, offset, hasMore, nextOffset?, groups?, matchMode, error? }` (eliminando o polimorfismo Array vs Objeto) e aplicar `toModelOutput` consistente em `search_tools`.
   - Em `query: "*"`, ordenar por prioridade de grupo (`filesystem`, `code`, `shell`, `git`, `harness-control`, `workspace` antes de grupos secundários e legacy hooks), impedindo que `add_knowledge_source` e `create_hook` ocultem `list_lines`, `create_line`, `file_read` e `run_shell`.

### Critérios de Validação (Fase 2)
- Teste unitário chamando `search_tools({ query: "*", include_schema: true })` sobre o catálogo completo de 230+ tools do `lilkagent`: resposta **100% JSON válido** (nunca `truncated: true` do pruner), `list_lines`/`file_read`/`run_shell` acessíveis, paginação completa via `offset`/`nextOffset` percorrendo 100% dos tools sem perda, e `group:<slug>` funcionando para todos os grupos anunciados em `discoverableToolGroups`.

---

## Fase 3 — Code Mode (`execute`) Direto no Workspace & Contratos de Retorno Unificados (P0/P1)

**Objetivo:** Reduzir a taxa de erro de tool no Lilka de **8%–15% para ~0%**, tornando `execute` uma camada fluida de composição sequencial/paralela de tools.

### Ações Técnicas
1. **Melhorias no `CodeModeRunnerService` ([code-mode-runner.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/code-mode-runner.service.ts), [dotagents-code-mode-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-code-mode-capability.service.ts)):**
   - Propagar `workspaceCwd` de `ToolExecutionScope` (`workspacePath` / `resolveWorkspaceRoot`) até `CodeModeRunnerService` e executar `Bun.spawn` com **`cwd: workspaceCwd`** e `WORKSPACE_ROOT` no `env`, mantendo o script temporário fora do repositório em `tmpdir()`.
   - Reescrever imports estáticos relativos (`./...`, `../...`) no prólogo de `prepareCodeModeSource` para o caminho absoluto dentro de `workspaceCwd`, e dar suporte a **imports estáticos multi-linha** (`import {\n ...\n } from '...'`).
   - Aprimorar o proxy `tools`:
     - Expor `Object.keys(tools)` / `ownKeys` com a lista exata das tools permitidas no `execute`.
     - Rejeitar chamadas com argumento posicional não-objeto (`tools.file_read('src/dag.ts')`) com erro explícito mostrando o formato esperado `{ ... }` (em vez de silenciar para `{}`).
   - Aprimorar diagnósticos e saída:
     - Preservar `code`, `cause`, `nextStep`, `details` e `hint` em `toolFailureMessage` (adicionando `'hint'` em `TOOL_FAILURE_ENVELOPE_KEYS`).
     - Ajustar stack traces descontando o número de linhas do wrapper `runnerSource` para mostrar a linha real do código do modelo.
     - Preservar `logs` junto do retorno (`{ result, logs }`) quando houver `console.log` e `return` (ou `lastToolResult` + `logs` quando omitido `return`), alinhado ao `WorkBrowserExecuteRunnerService`.
2. **Padronizar e documentar contratos de retorno e parâmetros das core tools:**
   - **`file_list` ([dotagents-filesystem-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data.ts)):** documentar claramente o retorno e retornar saída ordenada/previsível (oferecer formato estruturado ou lista limpa de entradas com tipo/tamanho sem cabeçalhos sintéticos `1 user group` que induzem `files.filter is not a function`, preservando testes existentes).
   - **`git_*` (24 tools) e `shell_*` (10 tools) ([dotagents-git-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-git-tools.data.ts), [dotagents-shell-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-shell-tools.data.ts)):** declarar explicitamente em todas as descrições e metadados de retorno o formato `{ output, stdout, stderr, exitCode, signal, timedOut }`; adicionar filtro opcional `paths` em `git_diff`.
   - **Alinhamento de parâmetros e erros entre irmãs (com aliases retrocompatíveis):**
     - `file_read_range`: aceitar `startLine`/`endLine` (além de `start`/`end`); `file_edit_range` ([code.tools.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/system/code/code.tools.ts)): validar inteiros e tratar `content: ""` como remoção de linhas.
     - `grep_search`: aceitar `path` como alias de `dirPath` e respeitar `.gitignore` por padrão (com flag opcional `includeIgnored`).
     - `ast_edit` / `ast_grep` ([ast-grep.tools.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/system/code/ast-grep.tools.ts)): lançar/retornar erro estruturado `{ success: false, error }` em vez de string `"Error: ..."`.
     - `file_replace_text`: adicionar flag opcional `replaceAll` (default preservado ou documentado) com retorno claro.
     - `create_line` ([dotagents-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-capability.service.ts)): retornar `{ success: true, entity: 'line', action: 'created', id, name, completedStationId, failedStationId }`.
     - `list_stations`: incluir `subLineId` e `subLineName` junto de `subAgencyId`.
     - `create_task` / `get_task` / `wait_for_task` / `list_task_comments` ([dotagents-task-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-task-capability.service.ts)): aceitar `id` e `taskId` como aliases mútuos; `create_task` resolver `lineId` também por nome da Line; `get_task` retornar `lineId`, `stepExecutions`, `terminalOutcome` e `qualityGateBypasses`.

### Critérios de Validação (Fase 3)
- Testes em `code-mode-runner.service.test.ts` cobrindo: `cwd === workspaceCwd`, imports multi-linha e relativos `./...`, erro explícito em argumento posicional, preservação de `code`/`nextStep`/`details`/`hint`, linha correta na stack trace e `logs` + `return`.
- Testes cobrindo os novos aliases (`startLine`/`endLine`, `path`/`dirPath`, `id`/`taskId`), `create_line` retornando IDs terminais, `git_diff` com `paths`, e `ast_edit` rejeitando em erro.

---

## Fase 4 — Line Bloqueante/Streaming ("Line Como Subagent") & Remoção/Ampliação Exponencial de Limites (P0)

**Objetivo:** Fazer o `lilkagent` acompanhar a Line até a conclusão real antes de avaliar/encerrar, e eliminar cortes artificiais de tempo e custo no runtime e nos benchmarks.

### Ações Técnicas
1. **Execução bloqueante/streaming de Line (`run_line` + `create_task({ wait: true })` + `wait_for_task` event-driven):**
   - Implementar tool de primeira classe **`run_line`** (exposta via bridge streaming `async *execute`, nos moldes de `execute` e `src/cli/commands/run/executors.ts:163-190`) e opção `wait?: boolean` em `create_task`:
     - Cria a task (`autoStart: false`), assina `TaskLiveEventService.subscribe(taskId, signal)` para emitir progresso das estações ao vivo (sem polling de 2s) e aguarda `ExecuteTaskUseCase.execute(taskId)` até estado terminal (`completed` | `failed` | `cancelled`).
     - Mantém `StreamIdlePauseTracker` pausado durante toda a execução da Line e propaga `abortSignal` do pai diretamente para `TaskAbortRegistryService.abort(taskId)` + `CancelTaskUseCase.execute(taskId)`.
     - Retorna pacote estruturado completo: `{ success: status === 'completed' && qualityGateBypasses.length === 0, taskId, lineId, status, terminalOutcome, output, qualityGateBypasses, steps, comments }`.
   - Refatorar `wait_for_task` ([dotagents-task-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-task-capability.service.ts)):
     - Substituir polling fixo por `TaskLiveEventService.subscribe` com checagem inicial.
     - Remover o teto duro de `120s`/`600s` (`timeoutSeconds` omitido ou `0` = aguardar até estado terminal ou `abortSignal` do pai).
     - Retornar `success: false` quando `timedOut === true` ou `status !== 'completed'` (nunca `success: true` em timeout/falha!), incluindo `steps`, `terminalOutcome` e `qualityGateBypasses`.
   - Atualizar [executors.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/run/executors.ts): se um chat encerrar com tasks filhas de Line ainda ativas, aguardar ou encerrar de forma controlada sem corromper arquivos no meio da escrita.
   - Atualizar [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) e [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts) para usar `run_line` como caminho padrão de execução de Lines.
2. **Ampliação exponencial / remoção de limites internos do Lilka:**
   - `CodeModeRunnerService`: elevar `DEFAULT_TIMEOUT_MS` para `600_000` (10 min) e `MAX_TIMEOUT_MS` para `3_600_000` (60 min).
   - `run_shell` (`dotagents-shell-tools.data.ts`, `dotagents-script-tools.seed.ts`) e `DotAgentsScriptRunnerService`: elevar default para `300_000` (5 min) e teto para `1_800_000` (30 min), e `MAX_OUTPUT` seguro sem `SIGKILL` prematuro em logs de build.
   - `await_process` (`background-process-registry.service.ts`, `dotagents-script-tools.seed.ts:2670`): remover hardwire de `120_000ms` (permitir aguardar até conclusão ou `abortSignal`) e propagar `context.abortSignal`.
   - `UserSettingsEntity.defaultTimeout` + `GetOrCreateDefaultUserSettingsUseCase`: remover downgrade forçado `600_000 → 120_000`, elevar default para `300_000ms` (5 min) e `DEFAULT_CLOUD_FIRST_CHUNK_TIMEOUT_MS` para `120_000ms` (2 min) mantendo pausa durante tools.
   - `spawn_subagent` / `spawn_subagent_team` (`subagent-executor.adapter.ts`): remover wall-clock duro de `120s` por turno (usar `abortSignal` pai + idle timeout) e elevar `MAX_TOOL_STEPS` de `8` para `100`.
   - `task-step-traversal.service.ts`: tornar `MaxVisitsPerStep` dinâmico (`Math.max(12, maxRetries + 4)`), corrigir off-by-one local vs cloud em `maxRetries`, e sinalizar claramente `qualityGateBypasses` sem mascarar falha como sucesso.
   - `JournalPartBuffer` + `tool-output-pruner.ts`: elevar limite seguro por parte para `256 * 1024` e `DEFAULT_TOOL_OUTPUT_MAX_BYTES` para `128 * 1024`.
3. **Remoção de limites artificiais nos runners de benchmark:**
   - [multi-harness-runner.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/adapters/multi-harness-runner.ts), [run-pareto-matrix.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/pareto/run-pareto-matrix.ts), [run-harbor-suite.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/run-harbor-suite.ts): suportar `--timeout-ms 0` (sem limite por tarefa) e `--max-usd 0` / `--no-budget-limit` (sem teto de custo/tokens), e repassar flags de timeout no `executeHarborCell`.
   - [lilka_agent.py](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/lilka_agent.py): adicionar `+45s` de grace outer (`timeout_sec + 45`) em `environment.exec` quando `timeout_sec > 0` para garantir gravação de `/logs/agent/lilka-trace.json`.

### Critérios de Validação (Fase 4)
- Teste de integração de `run_line`: dispara Line com `Implementer → AdversarialReviewer` (com 1 rework), comprova streaming de progresso, pausa de idle timeout, cancelamento acoplado ao `abortSignal` e retorno terminal rico com `steps` e `qualityGateBypasses`.
- Teste de `wait_for_task`: comprova espera sem teto artificial via `TaskLiveEventService`, `success: false` em `failed`/`timed_out` e retorno completo.
- Testes dos novos limites de timeout (`CodeModeRunnerService`, `stream-idle-timeout`, `task-step-traversal`, `multi-harness-runner --timeout-ms 0`, `run-pareto-matrix --max-usd 0`).

---

## Fase 5 — Doom-Loop / Repeated-Error Guard & Compactação Mid-Generation (P1)

**Objetivo:** Impedir que modelos fracos ou presos queimem centenas de chamadas repetidas e evitar parada seca em 70% da janela de contexto em tarefas longas.

### Ações Técnicas
1. **Doom-Loop & Repeated-Error Guard ([ai-stream.mapper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts) + serviço dedicado `tool-loop-guard.ts`):**
   - Calcular fingerprint determinístico `(toolName, canonicalJson(args))` + assinatura normalizada de erro/resultado repetido a cada step em `prepareStep` / wrapper de execução de tools.
   - Escada de 2 níveis:
     - **Nível 1 (3 chamadas consecutivas idênticas ou 4 erros consecutivos idênticos):** anexar orientação acionável (`loopGuardWarning`) no retorno da tool forçando mudança de estratégia ou inspeção de schema.
     - **Nível 2 (6 chamadas consecutivas idênticas):** curto-circuitar a execução repetida com erro estruturado de circuit-breaker e encerrar limpo via `stopWhen` na 8ª repetição consecutiva, registrando telemetria em `diagnostics`.
2. **Compactação mid-generation ([ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts), [ai-stream.mapper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts)):**
   - Avaliar e religar `streamWithCompaction` quando a janela de contexto atingir o limiar (em vez de `compressionEnabled = false` hardcoded parando o turno sem compactar), com teste de integração validando continuidade após 70% de contexto.

### Critérios de Validação (Fase 5)
- Testes unitários simulando 3, 6 e 8 chamadas idênticas consecutivas (e 4 erros consecutivos): verifica aviso no nível 1, bloqueio no nível 2 e parada limpa sem afetar chamadas legítimas distintas.
- Teste validando compactação mid-generation ou continuidade segura ao atingir o limiar de contexto.

---

## Fase 6 — Harbor 0.31.0 via Colima & Rodada de Validação Empírica (P2)

**Objetivo:** Validar o impacto real na nota final sem re-rodar nenhum harness concorrente.

### Ações Técnicas
1. **Suporte nativo a Colima nos runners Harbor ([run-harbor-suite.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/harbor/run-harbor-suite.ts), [preflight.ts](file:///Users/caleul/Documents/Work/Projects/lilka/test/benchmarks/pareto/preflight.ts)):**
   - Auto-detectar `unix://$HOME/.colima/default/docker.sock` quando `DOCKER_HOST` não estiver definido e `/var/run/docker.sock` falhar, injetando `DOCKER_HOST` no `probeHarborPreflight` e no `executeHarborPlan`.
   - Adicionar script de empacotamento do tarball Linux `arm64` (`dist-lilka-cli-linux/lilka-cli-linux-arm64.tar.gz`) rodando `build:cli-runtime` em container Linux via Colima.
2. **Gate estático e de regressão completo:**
   - `bun run build:cli-runtime`, suíte completa de testes unitários/integração/benchmarks (Bun + Python Harbor) e `bun run check` (`runtime-policy`, `tsc --noEmit`, `biome`, `knip`, `depcruise`, `React/NestJS Doctor`, `Fallow` sem regressão).
3. **Validação empírica (apenas `lilka-meta`, sem limites artificiais, sem re-rodar peers):**
   - **Etapa A (`hard-stateful`):** rodar **somente `lilka-meta`** nos 3 tiers (`weak`, `workhorse`, `frontier`) com `--timeout-ms 0 --max-usd 0` comparando diretamente com os 12 baselines já cacheados em `test/benchmarks/baselines/hard-stateful/` (`$0` em peers). Meta: zerar `Permission denied`, zerar loops de `run_shell`/`execute`, manter `100%` Cross-Task Reuse no `workhorse` e eliminar bypass de Line no `frontier`, convertendo os `24/25` testes ocultos em `pass@1 >= 66,7%–100%`.
   - **Etapa B (Harbor 0.31.0 via Colima):** iniciar Colima (`colima start --cpu 6 --memory 8 --disk 60 --arch aarch64`), empacotar o tarball Linux `arm64`, validar 1 tarefa smoke e rodar **`lilka-meta`** no split oficial do `terminal-bench@2.0` comparando direto contra o leaderboard público (`tbench.ai`).

---

## Paralelização Sugerida na Execução

As Fases **1 a 5** têm fronteiras de arquivos limpas e podem ser executadas em paralelo por subagentes dedicados após aprovação deste plano:
- **Track A (Fase 1):** Hooks padrão RTK + permissões (`workspace-tools-permissions.seed.ts`, `ai.adapter.ts`, `instruction-context.ts`, `create_agent`, skills/prompts).
- **Track B (Fase 2):** `search_tools` sem truncamento, paginação, assinaturas TS e ranking (`tool-search.engine.ts`, `discovery-tool-set.builder.ts`, `dotagents-script-tools.seed.ts`).
- **Track C (Fase 3):** Code Mode `cwd = workspaceCwd`, multi-line imports, contratos de retorno e aliases de tools (`code-mode-runner.service.ts`, `dotagents-*-tools.data.ts`, `code.tools.ts`, `ast-grep.tools.ts`).
- **Track D (Fase 4):** `run_line` bloqueante/streaming, `wait_for_task` event-driven e ampliação exponencial de limites internos e de benchmarks.
- **Track E (Fase 5 + Fase 6 prep):** Doom-Loop Guard + compactação mid-generation + auto-detecção Colima e build script do tarball Linux Harbor.
