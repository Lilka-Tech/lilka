# Plano de Evolução do Harness do `lilkagent` & Lines 2.0

> **Base técnica:** [profiling.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-xray/profiling.md)
> **Objetivo:** Eliminar o imposto mecânico de latência (`4,7–6,2×`), tokens (`2,4–4,1×`), edição frágil e cegueira de contexto identificados no Raio-X, preservando Progressive Discovery (`list_tools`, `search_tools`, `execute_tools`) e a natureza **agnóstica de domínio** das Lines (qualquer fluxo, qualquer formato).

---

## Visão Geral das Ondas

| Onda | Prioridade | Escopo | Meta Quantitativa |
|---|---|---|---|
| **Onda 1** | **P0** | Motor de Execução de Tools In-Process, Payloads & Ergonomia de Edição | Latência de core tools `-80–95%` (`~300 ms` → `<2 ms`), tokens de shell/git `-50–70%`, zero corrupções off-by-one |
| **Onda 2** | **P0** | **Lines 2.0** (Orientação, Handoff Estruturado, Evidência Condicional, `quality_gate` & Retrabalho) | Custo/tempo das Lines de `4–6×` → `~1,3–1,6×`, 100% das stations orientadas no Turn 1, retrabalho eficaz (`reworkCount > 0` resolvendo falhas) |
| **Onda 3** | **P1** | Enxugamento Step-1, Discovery em TypeScript, Poda do Catálogo & Pruning Nativo | Step-1 de `~5,2k` → `~2,2k` tok, catálogo `199–299` → `~60–80` tools, redução de `-60–80%` nos tokens acumulados em sessões longas |
| **Onda 4** | **P1** | Hooks com Cache, Cobertura no `code_mode` & Zero Bloqueio Desnecessário | Zero scan em disco por tool call, 100% dos guardrails ativos no `code_mode`, fim das 4–5 chamadas LLM extras por turno |

---

## Onda 1 (P0) — Motor de Execução de Tools, Payloads e Ergonomia de Edição

### 1.1 Core Tools Confiáveis In-Process + Otimização de Subprocessos Externos
- **Problema:** `dotagents-script-tools.seed.ts` coloca `filesystem`, `shell`, `git`, `run_validation` e `render_html` em subprocesso Bun frio por chamada (`mkdtemp` + `Bun.serve` + 2 escritas + `Bun.spawn` + 5× `Bun.build` + reload de `zod` + `rm -rf` = `~250–500 ms` por `file_read`), sem isolamento real de SO.
- **Implementação:**
  1. Migrar core tools confiáveis gerenciadas pelo Lilka (`filesystem`, `shell`, `git`, `run_validation`, `render_html`) para execução **in-process** no host (mantendo toda a validação de fronteira de workspace, bloqueio de segredos e `killProcessTree` do G8).
  2. Em `dotagents-script-runner.service.ts` (usado por scripts de projeto `.agents/tools/`, `run_js`, `run_python`): subir `Bun.serve` RPC apenas **sob demanda** quando a tool declarar capabilities (`model`/`decisions`/etc.), e trocar `SHELL -lc` por `-c` com `PATH` resolvido no boot para evitar recarregar `.zshrc`/`.bash_profile` a cada comando.
  3. Em `code-mode-runner.service.ts` e `tool-discovery.service.ts`: eliminar serializações redundantes `JSON.stringify`/`parse` (`toJsonValue`), trocar cache Ajv por `WeakMap<ToolParametersSchema, ValidateFunction>` (sem SHA-256 por chamada) e aplicar TTL/debounce no `loadProjectToolDefinitionsIfChanged()`.

### 1.2 Fim da Duplicação `{ output, stdout, stderr }` e Limites Seguros
- **Problema:** `run_shell`, `git_*` e `run_validation` duplicam `stdout + stderr` dentro de `output` (dobrando tokens, até `112 KiB` em 1 `run_shell`); `run_validation` trunca só o início (`slice(0, 4000)`) cortando falhas no fim; `git_diff` >500 KB estoura `1 MiB`.
- **Implementação:**
  1. Em `dotagents-shell-tools.data.ts`, `dotagents-git-tools.data.ts` e `dotagents-script-tools.seed.ts` (`run_validation`):
     - Retornar `output` unificado com corte head+tail de **16 KiB** (mantendo `stderr` apenas quando separado e não duplicado — ou omitindo `stdout`/`stderr` redundantes quando iguais a `output`, preservando compatibilidade com `res.output`), com `truncated: true` e `fullOutputPath` em `os.tmpdir()` para logs completos (até 10 MiB).
     - Trocar o corte head-only de `run_validation` por head+tail preservando o final dos testes (onde `pytest`/`bun test`/`jest` imprimem o resumo de erros).
     - Aplicar o mesmo limite + spill em `git_diff` e `git_log` (eliminando o crash `DOTAGENTS_SCRIPT_OUTPUT_LIMIT`).
  2. Bump de `seedVersion` nos tools afetados.

### 1.3 Leitura Numerada, Edição Cirúrgica e Busca Limitada
- **Problema:** `file_read`/`file_read_range` não emitem números de linha; `file_edit_range` não valida conteúdo (off-by-one corrompe silenciosamente); `file_replace_text` usa `replaceAll: true` por padrão e ecoa `search`; `file_find` não suporta glob e ignora `.gitignore`; `grep_search` não tem limites.
- **Implementação:**
  1. **`file_read` e `file_read_range`:** emitir linhas numeradas `1| <linha>` por padrão, incluir cabeçalho `[path: lines X-Y of N]`, e aplicar cap seguro padrão no `file_read` (ex.: `400` linhas ou `32 KiB`, com `startLine`/`endLine` opcionais e indicação clara de como ler o restante).
  2. **Edição cirúrgica (`file_replace_text` / `file_edit_range`):**
     - Corrigir `file_replace_text` para **`replaceAll: false` por padrão**, validar unicidade quando `replaceAll: false`, aceitar múltiplos edits atômicos (`edits?: Array<{ search, replace }>`), retornar **snippet de diff compacto** (5–15 linhas) em vez de ecoar `search`, e em caso de mismatch retornar diagnóstico da linha mais próxima (normalizando indentação/whitespace para localizar o trecho).
     - Em `file_edit_range`: aceitar `expectedFirstLine?: string` opcional e retornar diff/contexto de confirmação após edição.
     - Em `ast_edit`/`ast_grep`: cachear verificação de `sg --version` por processo (1× em vez de toda chamada) e corrigir retorno de diff em arquivos untracked.
  3. **`grep_search` e `file_find`:**
     - `grep_search`: adicionar `maxResults` (default `50`), limite de caracteres por linha (`300`), `glob`, `contextLines` (`-C`) e `mode: 'content' | 'files_only' | 'count'`.
     - `file_find`: suportar glob real (`*.test.ts`) respeitando `.gitignore` (via `rg --files` com fallback JS), com cap de `200` entradas.
  4. **Segurança `readOnly: true`:** marcar explicitamente `readOnly: true` em todas as tools de leitura (`file_read`, `file_read_range`, `file_list`, `file_find`, `file_stat`, `file_line_count`, `file_diff`, `git_status`, `git_diff`, `git_log`, `grep_search`, `project_structure`, `extract_symbols`) corrigindo `isGrantedPermissionReadOnly`.

### Critérios de Validação (Onda 1)
- Benchmark unitário de latência provando `file_read` `< 5 ms` (vs `~300 ms`), `run_shell` sem duplicação `< 20 KiB` JSON com spill íntegro em `fullOutputPath`, `git_diff` >1 MB sem crash, `file_read` numerado + `file_replace_text` com `replaceAll: false` + diagnóstico de mismatch, `grep_search`/`file_find` respeitando `.gitignore` e caps, e `isGrantedPermissionReadOnly` mantendo agentes read-only em `'read-only'`.

---

## Onda 2 (P0) — Lines 2.0 (Agnósticas de Domínio, Orientadas e Sem Cegueira)

> **Princípio de design:** Uma Line é um grafo durável de estações para **qualquer domínio e qualquer formato** (engenharia, pesquisa, redação, análise, operações, revisão, pipelines paralelos). O protocolo explícito de roteamento (`send_task`) permanece intacto para preservar intenção, fronteiras de responsabilidade e separação de papéis.

### 2.1 Bloco de Orientação Estruturado (`<line_context>`) em `generate-task-step-message.use-case.ts` e `agency-orchestration-operational.ts`
- Substituir o cabeçalho seco de 3 linhas (`Line task / Goal / Role`) + boilerplate longo (`1.842` chars) por um bloco enxuto (~800–1.000 chars) que situa a station imediatamente no Turn 1:
  - **Identidade e objetivo da Line:** nome da Line + objetivo geral.
  - **Mapa compacto da topologia:** fluxo das stations com marcador **`[YOU ARE HERE]`** na station atual (ex.: `1. Research -> [2. Draft (YOU ARE HERE)] -> 3. Review (gate, returns->Draft) -> Completed`).
  - **Papel e fronteira de responsabilidade:** nome, tipo, tentativa (`attempt k/N`), instruções específicas da station e regra objetiva de escopo (*execute apenas a responsabilidade desta station; não repita trabalho upstream já concluído*).
  - **Trilha upstream compacta:** 1–2 linhas por station já executada (resumo de `observations`/`artifacts`), evitando que a station precise chamar `list_past_steps` + `read_past_steps` só para saber o que aconteceu.
  - **Destinos permitidos com responsabilidade:** para cada destino em `allowedNextStepIds`, exibir `Nome da Station (ID)` + **resumo da responsabilidade da station receptora** — assim quem envia sabe exatamente o que preparar no handoff.
  - **Lista das próprias tools autorizadas da station:** exibir os nomes das tools concedidas àquela station dentro do `lilka:execution` (mantendo Progressive Discovery — sem precisar gastar 1 turno chamando `list_tools({})` para descobrir quais 8 tools possui).

### 2.2 `send_task` Enriquecido e Agnóstico de Domínio (`agency-runtime-capabilities.ts` + `task-step-traversal.service.ts`)
- Manter 100% de retrocompatibilidade (`instruction` + `targetStepId` obrigatórios, `label` quando terminal) e evoluir o contrato de handoff:
  1. **Aceitar `targetStepId` por ID ou nome da station** (validado estritamente contra `allowedNextStepIds` + terminais permitidos), eliminando nudges extras por erro de UUID.
  2. **Adicionar campos opcionais estruturados de passagem de bastão** (funcionam em qualquer domínio — código, texto, pesquisa, ops):
     - `observations?: string` — o que foi feito, decisões tomadas, descobertas e riscos/pendências abertas.
     - `artifacts?: string[]` — entregáveis criados/modificados (caminhos de arquivos, URLs, IDs de documentos, registros).
     - `verification?: string` — checagens/evidências já executadas e seus resultados (testes, fontes verificadas, validações).
  3. **Envelope `<previous_station_handoff>` determinístico:** o motor monta a entrada da próxima station separando claramente `From`, `Instruction` (o que fazer agora), `Observations` (o que foi feito), `Artifacts` e `Verification`, com limites seguros por campo (4–8 KB) e apontando `read_past_steps` para detalhes completos.

### 2.3 `<station_handoff_evidence>` Condicional e Pré-Checagem Determinística Opcional
- **Evidência automática de workspace (condicional):** antes de disparar uma station downstream, **somente se** a task estiver em um workspace Git com alterações em relação ao estado anterior, anexar automaticamente um bloco compacto `<workspace_evidence>` (`git status --short`, `git diff --stat` e diff limitado a ~8–12 KB). Em Lines fora de workspace Git/arquivos (pesquisa, redação, análise via MCP), **nenhum ruído de Git é injetado**.
- **Pré-checagem determinística opcional (`preCheck` na definição da station / `quality_gate`):** permitir declarar opcionalmente na station (e via `create_line_workflow` / `create_station` / `update_station` / `line.md`) uma verificação determinística reutilizável — comando shell ou tool autorizada (`preCheck?: { command?: string; toolName?: string; args?: Record<string, unknown>; timeoutMs?: number }`), útil para testes, lint, validação de JSON/schema ou checagens de dados. O runtime executa o `preCheck` antes do LLM da station e injeta o resultado compacto em `<station_precheck_evidence>` (exitCode/status + saída head+tail), economizando turnos de descoberta e dando evidência objetiva imediata.

### 2.4 Confiabilidade Agnóstica de `quality_gate` & Continuação Neutra em Retrabalho
- Mantendo `quality_gate` 100% geral (JSON estruturado de resposta final, sem amarrar a código):
  1. **Corrigir parser guloso ([quality-gate-evaluator.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/quality-gate-evaluator.service.ts#L25)):** extrair primeiro o último bloco ` ```json ... ``` `, depois buscar objetos JSON balanceados **do final para o início** da resposta contendo `status`/`passed`/`approved`; só cair em heurística de texto ancorada em início de linha (eliminando falso positivo em `"No changes_required"` e quebra quando há trechos `{...}` no texto).
  2. **Fail-closed por padrão (`onMaxRetriesExceeded: 'fail' | 'bypass'`, default `'fail'`):** quando uma `quality_gate` esgota o limite de retries sem aprovação, a task **falha explicitamente** (roteando para a station de falha / `TaskStatus.FAILED` com o feedback final), deixando `'bypass'` disponível como opt-in explícito para gates consultivos.
  3. **Continuação neutra e compacta no retrabalho (sem enquadramento de "reprovação"):** quando o fluxo retorna para `returnStation`, montar a entrada em inglês como uma **continuação limpa a partir do estado atual** (como um novo agente dando prosseguimento, **sem mencionar rejeição ou reprovação de quality gate**):
     - `<current_work_state>`: recap compacto do estado atual (`previous_observations` + `previous_artifacts`, até ~2 KB, sem duplicar texto).
     - `<next_action_items>`: itens objetivos a endereçar nesta passagem (derivados do `feedback`), permitindo edição cirúrgica sem defensividade nem reescrita desnecessária.

### 2.5 Correções Mecânicas e Redução do Imposto de 4 Leituras
- **`create_line_workflow` / `ensureAgent`:**
  - Aceitar `tools` como alias de `toolIds`/`toolNames` (ou rejeitar chaves desconhecidas com mensagem clara), alertar/bloquear criação acidental de agente executor com `0` tools quando `toolIds` não foi omitido intencionalmente, e reconciliar permissões/prompt em `reuseExisting: true` quando houver drift.
  - Herdar `reasoningEffort`/`topP` do agente chamador quando omitidos; configurar stations criadas por padrão com `injectUserMemory: false` e `generativeUiEnabled: false` (menos ruído e menos queries por station).
- **Streaming e worktree:**
  - Reconhecer `{ entity: 'line_run', action: 'progress' }` em `isPreliminaryToolStreamEvent` (`ai-stream.mapper.ts:795`) para eventos fluírem ao vivo sem atraso de 1 step.
  - Limpar `workspaceStrategy` morto ou conectá-lo ao worktree real; parar de anexar `[Lilka] Workspace mantido em ...; nenhuma integração automática foi executada.` quando o `run_line` opera direto no checkout ativo (`!member.managed`).
- **Disciplina de orquestração no `lilkagent`:** ao optar por uma Line, passar o pedido completo do usuário no `run_line.input` sem ler o repositório inteiro antes, e aproveitar a evidência já verificada pela Line ao concluir (evitando a 1ª e a 4ª leituras redundantes).

### Decisões Fechadas de Lines 2.0
1. **`onMaxRetriesExceeded`:** padrão `'fail'` (fail-closed explícito), com `'bypass'` opt-in para gates consultivos.
2. **Retrabalho de station:** recap estruturado compacto (`<current_work_state>` + `<next_action_items>`) com enquadramento neutro de continuação (sem expor que houve reprovação de quality gate).
3. **Pré-checagem determinística (`preCheck`):** suportada como campo opcional na definição da station/`quality_gate`, executada antes do LLM com resultado injetado em `<station_precheck_evidence>`.

---

## Onda 3 (P1) — Contexto Step-1 Enxuto, Discovery em TypeScript, Poda do Catálogo & Pruning Nativo

### 3.1 Enxugamento do Step-1 (`~5,2k` → `~2,2k` tok) e Proteção de KV-Cache
- Eliminar a repetição 5× de Progressive Discovery e a duplicação literal entre `DEFAULT_SYSTEM_PROMPT`, `GLOBAL_LILKAGENT_PROMPT`, `LILKA_HARNESS_ENGINEER_SKILL` e `lilka:execution` (cada regra vive em **1 único lugar**).
- Remover o código morto `InstructionTools` (`discovery-runtime.prompts.ts:13-53`, 2.168 chars) e remover os aliases redundantes `arguments`/`parameters` do JSON Schema de `EXECUTE_TOOLS_SCHEMA` (mantendo a normalização silenciosa no runtime).
- Mover `a2uiGenerativeInstructionBlock` para **antes** dos blocos dinâmicos (protegendo prefixo de KV-cache) e garantir `LILKA_HEADLESS='true'` no `lilka chat` (impedindo vazamento de A2UI e `work_browser` no REPL terminal).
- Remover nota de ACP quando rodando em `AiAdapter` nativo e remover version string crua no corpo do prompt de projeto.

### 3.2 Progressive Discovery Sem Atrito
- Tornar **`format: "typescript"`** o padrão de `list_tools({ group })` e `search_tools(...)` (~3× menor que `json_schema` e exibe todos os parâmetros opcionais e tipos em 1 linha). Atualizar todos os prompts/skills para usar `format: "typescript"` em vez de `include_schema: true`.
- Embutir a assinatura TypeScript compacta da tool diretamente no erro **`TOOL_VALIDATION_ERROR`** (`tool-discovery.service.ts:224-233`), permitindo autocorreção imediata sem turno extra de `search_tools`.

### 3.3 Poda e Organização do Catálogo (`199–299` → `~60–80` tools limpas)
- Corrigir `PROJECT_EXCLUDED_TOOL_NAMES` (excluir os slugs reais `shell_print_work_directory`, `shell_head`, `shell_tail`, `shell_wc`, `shell_which`, `file_rename`, `file_line_count`, `dir_list`, `file_search`, `rtk_filter_text`, `process_conversation`, `json_parse`, `manage_user_hooks`) e aplicar a poda também ao perfil **Global `~/`** (removendo vazamento de 45 tools `work_browser` no CLI global).
- Quebrar os mega-grupos (`harness-control` 67 tools, `workspace` 55 tools) em grupos coesos menores (ex.: `lines`, `agents`, `harness`, `memory`, `knowledge`, `tasks`) e consolidar a superfície de memória (reduzindo as 17 tools sobrepostas de 3 APIs).

### 3.4 Pruning de Histórico Real e Cap de Modelo Separado do Journal
- **Separar caps:** manter `128 KiB` para persistência no journal/UI, mas aplicar cap de **`16–24 KiB`** na projeção `toModelOutput` (com ponteiro para arquivo/range).
- **Consertar `HistoryPruningProjectionService`:**
  1. Desembrulhar `execute_tools` (`input.name` + `input.args.path`) em `extractHistoryPruneCandidates()` para que a deduplicação de `file_read` funcione de fato.
  2. Rodar pruning determinístico **nativamente** (independente de `lilka-hooks`, cobrindo CLI `--no-hooks` e todas as stations de Line): remover reasoning antigo, deduplicar leituras repetidas do mesmo arquivo e mascarar outputs >4 KB com mais de 6–8 steps atrás.
  3. Baixar watermark para `~35%` (ou teto fixo ~60k–80k tok), incluir `systemPrompt + instructionBlocks + tools` na estimativa, respeitar `lastPrunedAtTokens` (histerese em blocos para preservar KV-cache) e corrigir starvation do `.slice(0, 16)`.

---

## Onda 4 (P1) — Hooks Rápidos, Seguros e Determinísticos

- **Cache real:** memoizar `DotAgentsHookLoaderService` (`AGENT.md` + catálogo de packs por mtime/ino, invalidado em escrita) e construir `DotAgentsRuntimeContextFactory` de forma **lazy** (só consultar modelos/DB quando um hook acessar `ctx.decisions`/`ctx.supportModel`).
- **Fechar bypass de segurança no `code_mode`:** rotear `DiscoveryToolSetBuilder.dispatchCodeMode()` pelo `ScopedLifecycleSink` (com guarda de reentrância) para que `guard_destructive_shell`, `pre_tool_memory_guard` e hooks customizados do usuário funcionem também dentro do `code_mode`.
- **Corrigir bugs de runtime nos hooks:**
  1. Respeitar `LILKA_DISABLE_DEFAULT_HOOKS` (`--no-hooks`) em runtime no `ScopedLifecycleSink` (não só nos seeders).
  2. Corrigir `createStreamingLifecycleWrapper` para aplicar `patchOutput` e `appendContext`.
  3. Disparar `session_end` apenas no encerramento real de sessão (não ao fim de cada turno em `GenerateConversationStreamUseCase`).
  4. Substituir `spawnSync('rg')` por execução assíncrona nos hooks de memória; restringir chamada S1 de `guard_destructive_shell` a comandos com tokens de risco (nunca bloquear `ls`, `git status`, `bun test`, `pytest`); padronizar cabeçalhos injetados em inglês e unificar `.agents/memories/` vs `.agents/memory/`.

---

## Critérios Globais de Aceite (Pós-Execução das Ondas)

1. **Qualidade estática & testes:** `tsc --noEmit`, `biome`, `depcruise`, `knip`, `check-repo-health` (0 novas violações) e 100% da suíte unitária/integração CLI + Lines + Tools passando.
2. **Validação empírica (comparação controlada no mesmo modelo):**
   - `hard-stateful` (`6/6`): queda mensurável de latência (`>= 50%`) e tokens acumulados (`>= 40%`), aumento de `taskLocalPassed` / `passed` e `reworkCount > 0` convertendo falhas reais em aprovações.
   - Harbor `terminal-bench@2.0`: manutenção de `0` erros de harness, redução de custo/tempo nas tasks com Line e aumento de taxa de aprovação.
