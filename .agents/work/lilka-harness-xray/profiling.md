# Raio-X Forense do Harness do `lilkagent` (Prompts, Skills, Tools, Hooks, Payloads & Lines)

> **Escopo:** Auditoria integral baseada no código-fonte real do repositório, medições em tempo de execução (Bun 1.4.2) e traces empíricos das rodadas `hard-stateful` e Harbor `terminal-bench@2.0`.
> **Pergunta central:** Mesmo com **0 erros de harness** nas 270 chamadas da última rodada Harbor, por que ainda estamos muito abaixo do potencial (notas baixas no `weak`, `2/6` vs `4/6` de `claude-code`/`goose` no `workhorse`, latência `4,7–6,2×` maior e `2,4–4,1×` mais tokens)?

---

## 1. Diagnóstico Executivo: Por Que Ainda Estamos Perdendo Nota, Tempo e Tokens?

Os 5 gargalos abaixo — todos verificados linha a linha no código-fonte — explicam por que o `lilkagent` hoje entrega menos do que a proposta arquitetural promete:

1. **Imposto de 4 leituras completas do repositório + stations "cegas" nas Lines (`4,7–6,2×` latência, `2,4–4,1×` tokens):**
   - `lilkagent` lê o repo inteiro antes de chamar `run_line` → `Implementer` nasce zerado (`history: []`, 11,7 KB de boilerplate) e lê o repo **pela 2ª vez** → `ReviewGate` nasce zerado (`history: []`, 9,9 KB de boilerplate, **sem `git diff`, sem `git status`, sem saída de testes**) e lê o repo **pela 3ª vez** (ou aprova no escuro!) → `lilkagent` relê arquivos e re-executa testes **pela 4ª vez**.
   - Em retrabalho (`changes_required`), `Implementer` recomeça com **`history: []`** (zero memória da tentativa anterior) — e descobrimos ainda que `AgencyAdapter.toSharedStep()` (`agency.adapter.ts:53-67`) **descartava `returnStepId`**, quebrando o retorno da `quality_gate` em runtime (corrigido agora no G14!).
2. **Subprocesso Bun frio + `Bun.serve` + 5× `Bun.build` para CADA `file_read`/`file_write`/`run_shell`/`git_*` (~1.500× mais lento que in-process):**
   - Ler um arquivo de 12 KB in-process leva **0,2 ms**; no Lilka hoje, **cada `file_read`** cria `mkdtemp`, sobe um servidor HTTP `Bun.serve`, grava 2 arquivos temporários, spawna um processo Bun frio, roda **5× `Bun.build()`**, carrega `zod` do disco, executa **3 validações** (Ajv + Zod host + Zod filho) e faz `rm -rf` — **~250–500 ms por chamada**. No `code_mode`, isso vira 3 processos aninhados (`code_mode` → `Bun` da tool → `$SHELL -lc`).
3. **Ergonomia frágil de leitura/edição e payloads duplicados:**
   - `file_read` e `file_read_range` **não emitem números de linha**, mas o prompt promove `file_edit_range` (que exige `startLine`/`endLine` exatos e **não verifica o conteúdo**, corrompendo arquivos silenciosamente em off-by-one — causa exata das falhas de compilação em `custom-memory-heap-crash`!).
   - `file_replace_text` tem `replaceAll: true` por padrão (risco silencioso), ecoa o `search` inteiro de volta no retorno e não mostra diff nem sugestão de match.
   - `run_shell`, `git_*` e `run_validation` ainda **duplicam `stdout + stderr` dentro de `output`** (dobrando os tokens de cada comando: até `112 KiB` em um único `run_shell`); `run_validation` trunca **só o início** (`slice(0, 4000)`), cortando justamente o resumo de erros no final dos testes; `git_diff` >500 KB estoura `1 MiB` e quebra.
4. **Pruning de histórico 100% morto para `execute_tools` + `tool-output-pruner` dimensionado para banco (`128 KiB`), não para contexto LLM:**
   - `HistoryPruningProjectionService` (`history-pruning-projection.service.ts:116`) lê `part.toolName` (`"execute_tools"`) e `input.path` (`undefined`), sem desembrulhar `input.name` / `input.args.path`. Resultado: deduplicação de `file_read` **nunca executa**; pruning só existe quando `lilka-hooks` está ativo (estações de Line ficam sem pruning!), só acorda em **58% da janela** (`580k` tokens em modelos de 1M!), e ignora `lastPrunedAtTokens` (quebrando KV-cache quando aciona).
   - `DEFAULT_TOOL_OUTPUT_MAX_BYTES = 128 KiB` (~35k–50k tokens por resultado) somado a `grep_search`/`file_read` sem limite de linhas/matches explica sessões acumulando **24M–65M de tokens de entrada**.
5. **Contexto Step-1 redundante (`~20 KB` / `~5,2k` tok antes da mensagem do usuário) + catálogo inchado (`199–299` tools) + hooks caros sem cache:**
   - A mecânica de Progressive Discovery aparece repetida **5 vezes** no Step 1 (`~8.042` chars = 39% do prompt base); o mandato de Lines aparece duplicado quase palavra por palavra entre `DEFAULT_SYSTEM_PROMPT` e `LILKA_HARNESS_ENGINEER_SKILL`.
   - Os 4 prompts ainda mandam usar `include_schema: true` (JSON Schema pesado: `harness-control` chega a **48,9 KB**, `create_line_workflow` = **5.015 B** vs **1.608 B** em `format: "typescript"`), e `TOOL_VALIDATION_ERROR` não devolve a assinatura compacta da tool.
   - `DotAgentsHookLoaderService` não faz cache: a cada tool call e a cada `prepareStep`, lê `.agents/agents/lilkagent/agent.md` (21,5 KB) **2 vezes**, escaneia 22 arquivos `.ts` em disco, roda ~10 queries SQLite, e em modo desktop dispara `session_end` (4–5 chamadas LLM) **a cada turno**; já no `code_mode`, todos os hooks por tool são **100% contornados**.

---

## 2. Raio-X do Contexto Step-1, Prompts, Skills e Catálogo de Tools

### 2.1 Composição Real do Step-1 (`lilkagent`, memória vazia, antes do prompt do usuário)

| Bloco enviado ao LLM | Origem | Chars | Tok est. (`/4`) | Preflight (`/2.4`) |
|---|---|---:|---:|---:|
| `DEFAULT_SYSTEM_PROMPT` (projeto `v11`) | [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts#L47-L52) | 3.236 | 809 | 1.349 |
| `lilka:execution` (10–11 grupos) | [instruction-context.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/instruction-context.ts#L86-L127) | 2.079–2.150 | 520–538 | 867–896 |
| `operational` (frase discovery) | [ai.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/ai.adapter.ts#L1109) | 164 | 41 | 69 |
| `skill:Lilka Harness Engineer` (`injectSkillMarkdown: true`) | [capability-context.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/capability-context.ts#L80-L95) + [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) | 7.844 | 1.961 | 3.269 |
| `a2uiGenerative` (Desktop — **vaza também no `lilka chat`!**) | [a2ui-generative.prompt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/prompts/a2ui-generative.prompt.ts#L7-L24) | 1.049 | 263 | 438 |
| `project-instructions` (mínimo `PRECEDENCE_HEADER`) | [hooks.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/outbound/packs/lilka-hooks/hooks.data.ts#L34-L38) | 454 | 114 | 190 |
| 3 tools top-level (`list_tools`, `search_tools`, `execute_tools`) | [discovery-runtime.definitions.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/runtime/discovery-runtime.definitions.ts) + [discovery-runtime.schemas.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/runtime/discovery-runtime.schemas.ts) | 5.886 | 1.472 | 2.453 |
| **Total Step-1 (Desktop / CLI `--no-hooks`)** | — | **20.783 / 19.209** | **5.196 / 4.803** | **8.660 / 8.004** |

### 2.2 Contradições e Desperdícios Específicos nos Prompts/Skills
- **5× repetição de Discovery (`8.042` chars = 39% do Step 1)** + duplicação quase integral do bloco Line-First (`4.583` chars) e hierarquia de edição entre `DEFAULT_SYSTEM_PROMPT` e `LILKA_HARNESS_ENGINEER_SKILL`.
- **`include_schema: true` vs `format: "typescript"`:** todos os 4 prompts ativos pedem `include_schema: true` (JSON Schema completo, 3× maior), enquanto `format: "typescript"` (compacto, ~90 B/tool) só aparece no código morto `InstructionTools` ([discovery-runtime.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/runtime/discovery-runtime.prompts.ts#L13-L53), 2.168 chars sem consumidor).
- **Hierarquia de edição invertida:** prompts colocam `ast_edit` em #1 (exige binário externo `sg`, default `dryRun: true` = 2 turnos), depois `file_edit_range` (sem verificação de conteúdo, sem números de linha no `file_read`), depois `file_replace_text` (`replaceAll: true`).
- **Sabotagem de KV-cache:** `a2uiGenerativeInstructionBlock` (estático, 1.049 chars) entra **depois** de blocos dinâmicos (`memory:*`, `project-instructions`, `conversation`), invalidando o prefixo entre turnos — e vaza no `lilka chat` porque `chat.ts` não seta `LILKA_HEADLESS='true'`.
- **Reviewer "read-only" com `run_shell`:** `LILKA_HARNESS_ENGINEER_SKILL:27` exemplifica `AdversarialReviewer` com `run_shell`, que no runtime promove `projectToolsAccess` para `'all'` (acesso total de escrita).
- **Schema `EXECUTE_TOOLS_SCHEMA` inflado:** declara 3 sinônimos (`args`, `arguments`, `parameters`) no JSON Schema (+242 B todo turno) apesar de `extractToolArgs()` já normalizar todos silenciosamente.
- **Idiomas misturados:** prompts em inglês, mas `lilka-hooks` injeta cabeçalhos em português (`## Precedência de Escopos`, `### Catálogo de Skills Ativas`) e `QualityGateEvaluator.buildRetryInput` monta feedback em português.

### 2.3 Catálogo de Tools do `lilkagent` (`199` a `299` tools!)

| Perfil | Grupos | Tools permitidas | Payload `list_tools({})` |
|---|---:|---:|---:|
| Projeto Local (Desktop) | 11 | **244** | 6.705 B (~1,7k tok) |
| Projeto Local (CLI headless) | 10 | **199** | 5.342 B (~1,3k tok) |
| Global `~/` (Desktop ou CLI) | **20** | **299** | **8.700 B (~2,2k tok)** |

- **Mega-grupos:** `harness-control` (**67 tools** de 9 domínios misturados; `json_schema` estoura o teto de 48 KB!), `workspace` (**55 tools**, incluindo **17 tools sobrepostas de memória** em 3 APIs paralelas), `work_browser` (**45 tools** granulares mesmo existindo `work_browser_execute`, vazando no Global CLI).
- **Exclusões quebradas ([workspace-tools-permissions.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed.ts#L68-L80)):** `PROJECT_EXCLUDED_TOOL_NAMES` exclui slugs inexistentes (`shell_pwd`, `shell_mkdir`, `shell_cp`, `shell_mv`, `shell_rm`, `shell_env`) enquanto deixa passar 5 wrappers finos (`shell_print_work_directory`, `shell_head`, `shell_tail`, `shell_wc`, `shell_which`), duplicatas literais (`file_move` === `file_rename`, `file_line_count` vs `shell_wc`, `rename_current_conversation` vs `update_conversation_title`, `list_tasks` vs `list_tasks_by_line`/`status`), e tools internas/de hook (`rtk_filter_text`, `process_conversation`, `json_parse`, `manage_user_hooks`).
- **Bug de segurança/política (`readOnly: false`):** `FILESYSTEM_TOOL_SPECS`, `SHELL_TOOL_SPECS`, `git_diff` e `git_log` omitem `read_only: true` → `defineTool()` marca `readOnly: false` → `isGrantedPermissionReadOnly` classifica **qualquer agente read-only com `file_read`** como `projectToolsAccess = 'all'`.

---

## 3. Raio-X de Execução de Tools, Latência, Payloads e Pruning

### 3.1 Custo Real Por Chamada (Medido em Bun 1.4.2 neste Host)

| Operação | Latência Real | Caminho Executado |
|---|---:|---|
| `Bun.file('package.json').text()` in-process | **0,15–0,22 ms** | Leitura nativa |
| `file_read` / `file_write` / `file_list` / `file_replace_text` atual | **~250–500 ms (~1.500×)** | `mkdtemp` → `Bun.serve` RPC → 2 gravações → `Bun.spawn(bun)` → **5× `Bun.build()`** → `zod` + 3 validações → `rm -rf` |
| `run_shell` / `git_*` / `run_validation` atual | **~500–2.500+ ms** (antes do comando!) | Tudo acima + `spawn($SHELL -lc)` (carrega `.zshrc`/`.bash_profile`) + (com `lilka-hooks`) chamada LLM síncrona em `guard_destructive_shell` |
| `execute_tools({ code_mode: true })` com `N` calls | **1 + N + S processos OS** | Processo Bun #1 (`code_mode`) → NDJSON → Processo Bun #2 por tool → Processo #3 (`bash`/`git`) + 4 serializações `JSON.stringify`/`parse` |

> **Observação arquitetural:** As core tools escritas pelo próprio Lilka (`filesystem`, `shell`, `git`, `run_validation`, `render_html`) rodam sem isolamento de SO (mesmo usuário/UID) e já validam limites de workspace no próprio código. Rodá-las em subprocesso frio não dá isolamento real e queima **~300 ms–1s** por chamada.

### 3.2 Defeitos de Ergonomia e Payload Por Tool Core
- **`file_read` / `file_read_range`:** sem números de linha (`1| ...`), sem limite de linhas/tamanho no `file_read` (arquivos grandes estouram `1 MiB` do runner ou jogam `128 KiB` no contexto), `file_read_range` declara apenas `required: ['path']` escondendo `start`/`end`.
- **`file_edit_range`:** edita só 1 hunk por turno, sem verificar conteúdo original, sem retornar diff/contexto; off-by-one corrompe silenciosamente.
- **`file_replace_text`:** `replaceAll: true` por padrão, match exato sem diagnóstico de linha mais próxima, ecoa `search` inteiro na resposta.
- **`ast_edit` / `ast_grep`:** spawna `sg --version` a cada chamada; `ast_edit` default `dryRun: true` (2 turnos); roda `git diff` inteiro do arquivo no retorno.
- **`file_find` / `file_search`:** `file_find` faz apenas `includes(pattern)` (globs `*.test.ts` retornam **0 matches**!) e ignora `.gitignore`; `file_search` lê todos os arquivos do disco em JS (incluindo binários/builds) e devolve só paths sem linha nem trecho.
- **`grep_search`:** nativo com `rg` (rápido!), mas **sem `maxResults`**, sem limite de tamanho de linha, sem filtro `glob`/`type`, sem linhas de contexto `-C` e sem modo `files_only`.
- **`run_shell` / `git_*` / `run_validation`:** duplicação de `{ output, stdout, stderr }` (2× tokens; `run_shell` chega a `112 KiB`, passando intacto sob o corte de `128 KiB`); `run_validation` corta só o começo (`slice(0, 4000)`) perdendo o fim dos testes; `git_diff` >500 KB estoura `1 MiB` e dá crash; `run_shell` perde `cd`/env/venv a cada chamada (`-lc`).
- **Descoberta (`list_tools` / `search_tools` / `TOOL_VALIDATION_ERROR`):** `list_tools({})` devolve só nomes; `list_tools({ group })` e `search_tools` usam `format: "summary"` (sem tipos nem params opcionais) em vez de `format: "typescript"`; `TOOL_VALIDATION_ERROR` não inclui a assinatura TS compacta da tool, forçando turno extra.

### 3.3 Por Que o Contexto Explodiu para `24M–65M` Tokens (`HistoryPruningProjectionService` + `tool-output-pruner`)
1. `DEFAULT_TOOL_OUTPUT_MAX_BYTES = 128 KiB` ([tool-output-pruner.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-output-pruner.ts#L1)) foi dimensionado para o buffer de persistência do journal (256 KB), **não** para orçamento de contexto LLM (~35k–50k tokens por resultado!).
2. `HistoryPruningProjectionService` ([history-pruning-projection.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/history-pruning-projection.service.ts#L116)) **não desembrulha `execute_tools`**: `toolName` é sempre `"execute_tools"` e `filePathHint` é `undefined` → deduplicação de `file_read` é 100% código morto!
3. Pruning **não roda sem `lilka-hooks`** (CLI `--no-hooks` e estações de Line ficam com **0 pruning** até a compactação emergencial de 70%!).
4. `HIGH_WATERMARK_RATIO = 0.58` ([helpers-pruning.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/outbound/packs/lilka-hooks/helpers-pruning.data.ts#L9)) espera chegar a **580k tokens** num modelo de 1M; `lastPrunedAtTokens` nunca é lido (quebra KV-cache a cada step); `MAX_S1_CANDIDATES_PER_PASS = 16` sofre starvation se S1 mantiver os 16 primeiros itens.

---

## 4. Raio-X dos Hooks (`ScopedLifecycleSink` + `lilka-hooks`)

- **Scan em disco sem cache a cada evento:** [dotagents-hook-loader.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/hooks/application/services/dotagents-hook-loader.service.ts#L836-L975) lê `AGENT.md` (21,5 KB) **2×**, faz `readdir`/`stat`/`readFile` nos 22 `.ts` de `lilka-hooks` e roda ~10 queries SQLite no `DotAgentsRuntimeContextFactory` a **cada tool call e cada `prepareStep`** (mesmo com contexto em 5%!).
- **Chamadas bloqueantes síncronas no hot path:** `guard_destructive_shell` chama S1 LLM em **todo `run_shell`** (até `ls` e `bun test`); `tool_error_triage` chama S1 + `supportModel` em erros; `extract_tool_facts`/`extract_facts` rodam `spawnSync('rg')` travando o event loop; `session_end` roda **após cada turno** (4–5 chamadas LLM/turno!).
- **Bypass crítico no `code_mode`:** `DiscoveryToolSetBuilder.dispatchCodeMode()` chama `discoveryService.execute()` direto, **pulando 100% dos hooks `tool_calling_*`** (`guard_destructive_shell`, `pre_tool_memory_guard`, `tool_error_triage` e hooks customizados do usuário).
- **Bugs adicionais:** `--no-hooks` só bloqueia seeding, não bloqueia execução de hooks TS já gravados em `AGENT.md`; `createStreamingLifecycleWrapper` descarta `patchOutput` e `appendContext`; há duas pastas de memória simultâneas (`.agents/memories/` no store nativo vs `.agents/memory/` no `lilka-hooks`).

---

## 5. Raio-X Profundo das Lines & Stations (Motor + Proposta Conceitual)

### 5.1 O Que Acontece de Verdade Dentro de um `run_line` Hoje
1. **Armadilhas em `create_line_workflow` / `ensureAgent`:**
   - Passar `tools: [...]` em vez de `toolIds` em `create_line_workflow` (sem `additionalProperties: false`) cria agente com **0 tools silenciosamente** (`projectToolsAccess = 'none'`).
   - `ensureAgent` (`reuseExisting: true`) retorna agente existente pelo nome **sem reconciliar `toolIds`, `systemPrompt` ou `temperature`** — um agente quebrado/sem tools é reutilizado para sempre.
   - `reasoningEffort`, `topP` e flags de contexto (`injectUserMemory`, `injectProjectMemory`, `generativeUiEnabled`, todos default `true`) não são controláveis/herdados corretamente.
2. **Boilerplate e cegueira das Stations:**
   - **Station 1 (`Implementer`)** nasce com **11.672 chars** de boilerplate (5.883 chars dos 3 proxies de discovery + 1.950 chars das 5 tools de Line + 1.997 `lilka:execution` + 1.842 protocolo `send_task`), `history: []`, **sem ver a lista das 7–8 tools que possui** no `lilka:execution` (forçando turno de descoberta!).
   - **Station 2 (`ReviewGate` / `quality_gate`)** nasce com **9.912 chars** de boilerplate, `history: []`, **e recebe APENAS a prosa do `send_task.instruction` da Station 1** — **zero `git diff`, zero `git status`, zero saída de testes, zero scan estático**!
   - **Retrabalho (`changes_required`):** Station 1 volta com **`history: []`** (zero memória da tentativa 1), recebendo wrapper em português que duplica `feedback` dentro de `failedReviewOutput`.
3. **Bugs Estruturais na `quality_gate` & `run_line`:**
   - **Bug crítico encontrado agora (em correção no G14):** `AgencyAdapter.toSharedStep()` (`agency.adapter.ts:53-67`) **descartava `returnStepId`**, fazendo qualquer rejeição cair no fallback e re-executar o próprio `ReviewGate` em vez de voltar para o `Implementer`!
   - **Regex guloso ([quality-gate-evaluator.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/quality-gate-evaluator.service.ts#L25)):** `text.match(/\{[\s\S]*\}/)` quebra sempre que o reviewer cita qualquer bloco de código `{...}` antes do JSON, caindo em heurística de substring (`"No changes_required"` vira **rejeição falsa**!).
   - **Bypass silencioso para `COMPLETED` ([task-step-traversal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-step-traversal.service.ts#L441-L471)):** esgotando `maxRetries`, a engine avança para `Completed` e marca a task como **`TaskStatus.COMPLETED`**!
   - **Cerimônia inútil de `send_task` em aresta única:** mesmo quando `allowedNextStepIds.length === 1` (destino 100% determinístico), o runtime exige `send_task` com UUID explícito + retries de protocolo se o agente omitir.
   - **Streaming atrasado de progresso:** `isPreliminaryToolStreamEvent` (`ai-stream.mapper.ts:795`) não reconhece `{ entity: 'line_run', action: 'progress' }`, segurando cada evento até chegar o próximo.
   - **`workspaceStrategy` morto:** `run_line` nunca cria worktree isolado (muta o checkout principal direto), mas `finalizeWorktreeExecution` ainda anexa `[Lilka] Workspace mantido em ...; nenhuma integração automática foi executada.` até em falhas.

### 5.2 Avaliação Honesta da Proposta de Lines (Onde Gera Vantagem vs. Onde Hoje Sabota o Resultado)
- **Onde a proposta de Lines É genuinamente diferenciada e provada em dados:**
  - **Separação autor ≠ verificador funciona:** em `hard-stateful` (`weak`), **100% das tarefas com Line executada** tiveram **0 novas violações de invariantes (`no_explicit_any`)**; em `cancel-async-tasks` (`weak`), usar `engineering-delivery` elevou de `3/6` para **`5/6` testes**; no `pareto` workhorse H5, o `AdversarialReviewGate` apontou as linhas exatas (`229, 270, 280, 319`) de `any` em `src/query.ts` que o implementador não enxergava sozinho.
  - **Fluxos multi-estágio reais** (branches paralelos em arquivos disjuntos, pipelines recorrentes, gates determinísticos + revisão especializada) são impossíveis em harnesses single-loop comuns.
- **Por que hoje as Lines perdem de `claude-code` / `goose` em benchmarks:**
  1. **Não é a ideia de Lines que falha — é o peso mecânico atual dela:** 4 leituras do repo + 21,6 KB de boilerplate somado nas 2 stations + subprocesso Bun frio em cada `file_read` + `ReviewGate` cego sem `git diff`/testes + `returnStepId` quebrado + rework sem memória (`history: []`) + `send_task` obrigatório em aresta única.
  2. Uma Line bem engenheirada deveria custar **~1,2–1,5×** um agente único (não **4–6×**!), entregando robustez drasticamente maior porque:
     - `lilkagent` **não lê o repo todo antes** de delegar e **não relê tudo depois** quando a Line já validou;
     - **Aresta única avança automaticamente** (sem `send_task`, sem UUID, sem 1,8 KB de protocolo);
     - **`quality_gate` recebe um pacote determinístico automático** (`git status` + `git diff` + saída do comando de teste/check) e decide por **tool estruturada** `submit_review_verdict`, sem precisar redescobrir o repo nem ser enganado por regex;
     - **Gates determinísticos (shell/script) rodam como pré-check barato** antes do LLM reviewer gastar 1 token sequer;
     - **Retrabalho preserva contexto** da tentativa anterior (editando cirurgicamente o que falhou em vez de recomeçar do zero).

---

## 6. Roadmap Priorizado de Evolução do Harness (Próxima Geração)

| Onda | Prioridade | Foco | Impacto Esperado |
|---|---|---|---|
| **Onda 1 — Motor de Execução & Payloads** | **P0** | (1) Mover core tools confiáveis (`filesystem`, `shell`, `git`, `run_validation`) para execução **in-process** (e lazy `Bun.serve` + warm worker para scripts externos); (2) eliminar duplicação `{ output, stdout, stderr }` + head+tail de 12–16 KB com `fullOutputPath` (incluindo `git_diff` e `run_validation`); (3) números de linha no `file_read`/`file_read_range` + `file_edit` cirúrgico (`replaceAll: false`, multi-hunk, diff curto, diagnóstico de mismatch) + caps no `grep_search`/`file_find` com `.gitignore` | **-80–95% latência de tools**, **-50–70% tokens por shell/diff**, fim de corrupções off-by-one |
| **Onda 2 — Motor de Lines & Stations 2.0** | **P0** | (1) Auto-avanço determinístico em stations com 1 próxima aresta (sem `send_task` nem 1,8 KB de protocolo); (2) pacote automático `<station_handoff_evidence>` (`git status`, `git diff`, check determinístico opcional) injetado na `quality_gate`; (3) tool estruturada `submit_review_verdict` + `onMaxRetriesExceeded: 'fail'` (sem regex guloso nem bypass silencioso); (4) continuidade de contexto no retrabalho (sem `history: []` cego); (5) `create_line_workflow` aceitando `tools`, reconciliando agentes obsoletos, corrigindo `isPreliminaryToolStreamEvent` e removendo `workspaceStrategy` morto | **Corta custo/tempo das Lines de 4–6× para ~1,3–1,6×**, ativa retrabalho real (`reworkCount > 0` eficaz), elimina rubber-stamping |
| **Onda 3 — Contexto, Discovery Enxuto & Pruning Real** | **P1** | (1) Unificar `DEFAULT_SYSTEM_PROMPT` + `LILKA_HARNESS_ENGINEER_SKILL` eliminando as 5 repetições (Step-1 de ~5,2k → **~2,2k tok**), mover A2UI para antes dos blocos dinâmicos (e fora do `lilka chat`), trocar prompts para `format: "typescript"` default e embutir assinatura TS no `TOOL_VALIDATION_ERROR`; (2) podar catálogo de `199–299` para ~60–80 tools limpas (separar `harness-control`, unificar 17 tools de memória, remover duplicatas/wrappers mortos, corrigir `readOnly: true`); (3) consertar `HistoryPruningProjectionService` (desembrulhar `execute_tools`, rodar pruning determinístico nativo sem depender de `lilka-hooks`, watermark ~35% + histerese real + separar cap de modelo `16–24 KiB` do cap de journal `128 KiB`) | **-50–60% tokens Step-1**, **-60–80% tokens acumulados em tarefas longas**, zero erros de validação repetidos |
| **Onda 4 — Hooks Rápidos & Determinísticos** | **P1** | (1) Cachear `DotAgentsHookLoaderService` e lazy `DotAgentsRuntimeContextFactory`; (2) rotear `dispatchCodeMode` pelo `ScopedLifecycleSink` (fechando bypass de segurança); (3) corrigir `--no-hooks` em runtime, `session_end` por encerramento de sessão (não por turno), `spawnSync('rg')` assíncrono, `guard_destructive_shell` só em comandos de risco, e unificar `.agents/memories/` | Elimina freezes de event loop, remove 4–5 chamadas LLM extras/turno e ativa guardrails determinísticos reais |
