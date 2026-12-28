# Profiling Técnico — Sistema de Memória e Hooks `.agents/` e `~/.agents/`

## 1. Objetivo e Escopo

Evoluir o sistema nativo de memória, skills e hooks do Lilka (`lilka-hooks` + runtime de lifecycle + serviços `DotAgentsMemory*`) para o layout canônico v0 em `.agents/` (subprojeto e projeto) e `~/.agents/` (usuário), sem compatibilidade com formatos legados.

## 2. Decisões Alinhadas com o Usuário

- **Migração v0 limpa:** evoluir o hookpack `lilka-hooks` e alinhar os serviços `DotAgentsMemory*` / `MemoryRouter` / `import-memory` / `evals` diretamente para o novo layout, sem manter leitura de fallback para artefatos antigos (`memories/facts/*.txt`, `BRIEF.md`, `memories/work/history.md`, `.agents/memory/`).
- **Separação entre `agents.md` e `memories/brief.md`:** `agents.md` permanece sob controle exclusivo do usuário (somente leitura para os hooks); `memories/brief.md` é gerado e mantido automaticamente pelo Consolidador (incluindo aprendizados comportamentais, resumo ativo e ponteiros recorrentes) e injetado no `SessionStart`.
- **`PreToolUse` (bloqueia e injeta se não lido):** quando um documento de `memories/domains/` ou `skills/` casa via `globs`/`triggers` e ainda não está no cache da sessão:
  - Em tools de mutação/execução (`file_write`, `edit_file`, `write_file`, `multi_edit`, `file_replace_text`, `file_edit_range`, `file_delete`, `ast_edit`, `run_shell`, `run_command`, `shell_exec`, `bash`, `execute_skill_script`, `run_skill_script`, `execute_skill_catalog_script`): **bloqueia** a chamada (`HOOK_BLOCKED`), **injeta** o conteúdo no retorno bloqueado e marca como lido no cache para a retentativa imediata passar.
  - Em tools somente-leitura (`file_read`, `grep_search`, `list_directory`, etc.): **injeta sem bloquear** e marca como lido no cache.
- **Consolidador e retenção segura:** gatilho híbrido no `Stop` (`>= 15` fatos pendentes após o checkpoint **OU** `>= 10` min de inatividade, além de flush no `session_end`), com retenção segura removendo apenas linhas estritamente anteriores ao checkpoint já persistido e arquivos diários 100% consolidados mais antigos que `retention_days` (default `7`).

## 3. Levantamento do Estado Atual no Código

### 3.1 SDK e Contratos de Eventos de Hook

| Arquivo | Estado Atual | Lacuna para o Novo Sistema |
| --- | --- | --- |
| `src/shared/dotagents-sdk/define-hook.ts` | 17 eventos em `DOTAGENTS_HOOK_EVENTS`; `session_start` retorna apenas `DotAgentsMetadataHookReturn \| void` | Falta evento `session_reset`; `session_start` precisa aceitar `appendContext` (`DotAgentsContextHookReturn & DotAgentsMetadataHookReturn`) |
| `src/server/shared/hooks/hook-contracts.ts` | `HookEventNameSchema` tem 17 eventos; `EFFECTS_BY_EVENT.session_start` permite apenas `run.metadata.patch` | Adicionar `session_reset` ao enum e `EFFECTS_BY_EVENT`; liberar `context.append` em `session_start` |
| `src/server/lilka/messages/domain/services/stable-agent-lifecycle.ts` | `resolveEventName` mapeia `run`, `turn`, `context` (`assembly`, `compression`, `limit_reached`, `prune`), `tool` | Adicionar mapeamento de `session_reset` (ex.: `boundary: 'context', operationKind: 'reset', phase: 'before'`) |
| `src/server/shared/dotagents/dotagents-hook-claude.codec.ts` | Mapeia `SessionStart`, `PreToolUse`, `PreCompact`, `Stop`, etc. | Adicionar `Compact` → `context_compression_after` e `SessionReset` → `session_reset` |
| `src/client/lilka/features/hooks/hook-moments.ts` | Catálogo visual de eventos acoplado a `HookEventNameSchema` (validado em `hook-moments.test.ts` + i18n `en/pt/es`) | Adicionar `descriptor('session_reset', 'session', AGENT_AGENCY_SCRIPT)` e chaves i18n `hooks.event.session_reset` / `.help` |

### 3.2 Runtime de Execução de Hooks e Ciclo de Vida

| Arquivo | Estado Atual | Lacuna Identificada |
| --- | --- | --- |
| `src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts` | `emit()` descarta o `state` retornado por `session_start`; suprime `DotAgentsMemoryHookRuntime` e hooks SQLite legados quando `lilka-hooks` está ativo; curto-circuita se `LILKA_INTERNAL=1` / `DOTAGENTS_INTERNAL=1` | Precisa armazenar buffer temporário de `dotAgentsAppendedContext` produzido em `session_start` (por `runId`/`conversationId`) para consumo em `ScopedConversationContextPlanExecutor` |
| `src/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor.ts` | Monta `instructions` e `turnContext` rodando `user_message_before` | Precisa drenar o buffer de `session_start` do `ScopedLifecycleSink` antes de montar o contexto final da mensagem |
| `src/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service.ts` | Executa hooks TS (`async` com `pendingAsyncTasks`), valida efeitos com `HookEffectForEventSchema`, aplica `appendContext` antes de retornar `blocked` | Quando `tool_calling_before` retorna `appendContext` + `block`, `applyHookResult` já popula `state.dotAgentsAppendedContext` e `state.toolBlocked`; precisamos garantir que `tool-set-builder.adapter.ts` e `acp-workspace-bridge.ts` entreguem `injectedMemoryContext` também no resultado bloqueado |
| `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts` (`L1015-L1060`) | `buildBlockedHookResult` retorna apenas `{ success: false, code: 'HOOK_BLOCKED', error }` sem anexar `dotAgentsAppendedContext` | Incluir `injectedMemoryContext` no retorno de `buildBlockedHookResult` (e em `buildBridgeBlockedResult` de `acp-workspace-bridge.ts`) |
| `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts` (`L525-L539`) | Truncamento por `editFromMessageId` apaga mensagens mas não emite `session_reset` | Emitir evento `session_reset` no truncamento de conversa (`editFromMessageId`) e na exclusão/reset de conversa (`DeleteConversationUseCase`) |
| `src/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case.ts` & `mid-generation-compaction.service.ts` | Já emitem `context_compression_before` e `context_compression_after` | Garantir `conversationId` propagado em ambos para limpeza exata do cache da sessão |

### 3.3 Hookpack `lilka-hooks` Atual vs Novo Alvo

Localização fonte: `src/server/lilka/hooks/outbound/packs/lilka-hooks/`:
- `index.ts`
- `helpers-core.data.ts` (`_scopes.ts`, `_frontmatter.ts`, `_search.ts`, `_session-cache.ts`)
- `helpers-memory.data.ts` (`_facts.ts`, `_work-history.ts`, `_consolidation.ts`, `_import-memory.ts`)
- `helpers-pruning.data.ts` (`_pruning.ts` — preservado)
- `helpers-evals.data.ts` (`_evals.ts` — preservado, ajustando corpus de dedup para `memories/brief.md` + `facts/` + `memories/domains/` + `memories/work/`)
- `hooks.data.ts` (12 hooks no pack oficial `lilka-hooks`, semeado em `~/.agents/hooks/lilka-hooks/` por `DotAgentsHooksSeed`)

Principais deltas no pack `lilka-hooks`:
1. **`_scopes.ts`:**
   - Remover fallback de `.agents/memory/` (usar estritamente `.agents/memories/`).
   - Mover `factsRoot` para `join(agentsRoot, 'facts')` e extensão `.md` (`YYYY-MM-DD.md` em `~/.agents/facts/`, `YYYY-MM-DD-{usuario}.md` em projeto/subprojeto).
   - Adicionar `briefPath = join(memoryRoot, 'brief.md')`, `domainsOverviewPath = join(domainsRoot, 'overview.md')`, `workOverviewPath = join(workRoot, 'overview.md')`.
   - Adicionar helper `ensureScopeLayout()` (criação automática de `facts/`, `memories/domains/`, `memories/work/`, `skills/` e proteção `.gitignore` para `.env` e `skills/*/.env`, **sem nunca tocar `agents.md`**).
   - Estender `readEffectiveMemoryConfig()` para ler parâmetros de consolidação e retenção (`consolidation.trigger`, `consolidation.pending_facts_threshold`, `consolidation.idle_timeout_minutes`, `retention.auto_prune_consolidated`, `retention.retention_days`).
2. **`_prompts.ts` (novo helper):**
   - Centralizar prompts internos estruturados para **Extrator**, **Consolidador** e **Consolidador de Memória de Trabalho (`memories/work/`)**.
3. **`_search.ts`:**
   - Busca textual direta via `rg` (ripgrep), com fallback `grep` e fallback FS puro em Node sobre `.agents/` e `~/.agents/` (`agents.md`, `facts/`, `memories/`, `skills/`), sem embeddings/banco vetorial.
4. **`_facts.ts`:**
   - Append atômico com lock de arquivo (`.lock` / operação serializada por arquivo) em `facts/YYYY-MM-DD[-{usuario}].md` no formato `- [HH:MM:SS] <fato>` (ou `[HH:MM:SS] <fato>`).
   - Deduplicação obrigatória via `_search.ts` contra `agents.md`, `memories/brief.md`, `memories/domains/`, `memories/work/`, `facts/` e `skills/`.
   - Checkpoint `<!-- consolidated-until: HH:MM:SS -->` posicionado logo após a última linha consolidada.
   - Retenção segura (`pruneConsolidatedFacts`): remove apenas linhas estritamente acima do checkpoint persistido e apaga arquivos diários 100% consolidados com idade superior a `retentionDays` (nunca removendo linhas abaixo do checkpoint).
5. **`_skills.ts` (novo helper):**
   - Scaffolding e gerenciamento de skills pelos hooks: `skills/{nome}/SKILL.md`, `scenarios/`, `scripts/`, `.env.example`, garantindo `.env` e `skills/*/.env` no `.gitignore`.
   - Detector de drift `.env.example` vs `.env` em scripts de skills (sem ler/expor valores de segredos).
6. **`_work-memory.ts` (substitui `_work-history.ts`):**
   - Consolidação da memória de trabalho da sessão em `memories/work/{trabalho-feito-na-sessao}.md` e manutenção do índice vivo `memories/work/overview.md`.
7. **`_consolidation.ts`:**
   - Avaliação do gatilho híbrido (`shouldRunConsolidation`: pendentes >= 15 OU inatividade >= 10 min OU `force` no `session_end`) + lock por escopo contra corrida concorrente.
   - Leitura estritamente incremental após o checkpoint `<!-- consolidated-until: HH:MM:SS -->`.
   - Atualização mínima cirúrgica:
     - `BRIEF` (comportamento/preferências/diretrizes aprendidas) → `memories/brief.md` (**jamais edita `agents.md`**).
     - `DOMAIN` → `memories/domains/{entidade}/{evento}.md` (frontmatter `globs`/`triggers`, linguagem de negócio, `[AXI-XX]`) + `memories/domains/{entidade}/overview.md` (somente se novo evento ou impacto estrutural) + `memories/domains/overview.md` (índice de entidades).
     - `SKILL` → `skills/{nome}/` via `_skills.ts` (`SKILL.md` + `scenarios/`, `scripts/`, `.env.example`, `.gitignore`).
     - `WORK` → `memories/work/{trabalho-feito-na-sessao}.md` + `memories/work/overview.md`.
   - Avanço atômico do checkpoint somente após todas as escritas bem-sucedidas + execução da retenção segura.
8. **Hooks do pack (`hooks.data.ts`):**
   - `session_context_injection.ts` (`session_start`) + `user_context_reinject.ts` (`user_message_before` para reinjeção em cache-miss pós-compact/reset + match de `triggers` no prompt).
   - `pre_tool_memory_guard.ts` (`tool_calling_before`): match `globs`/`triggers` + cache de sessão (bloqueia+injeta em mutação/execução; injeta sem bloquear em leitura) + checagem de drift `.env.example` vs `.env` em scripts de skills.
   - `pre_compact_reset_cache.ts` (`context_compression_before`), `compact_reset_cache.ts` (`context_compression_after`), `session_reset_cache.ts` (`session_reset`): limpam o cache de leitura da sessão.
   - `stop_memory_pipeline.ts` (`agent_message_after`, `async: true`, não-bloqueante, anti-recursão): roda Extrator em background, atualiza `memories/work/overview.md` + `memories/work/{sessao}.md` e avalia/dispara Consolidador conforme gatilho híbrido.
   - `consolidate_memory.ts` (`session_end`, `async: true`): flush final do Consolidador se houver fatos pendentes.
   - Hooks não-memória preservados: `guard_destructive_shell`, `tool_error_triage`, `context_history_pruner`, `capture_eval_signal`, `consolidate_evals`.

### 3.4 Alinhamento do Backend Compartilhado (`DotAgentsMemory*`, Schemas, `MemoryRouter`, `import-memory`)

| Arquivo | Ajuste Necessário (v0 limpo) |
| --- | --- |
| `src/server/shared/dotagents/dotagents-slug.ts` | `factsDir: 'facts'`, `memoryBriefFile: 'memories/brief.md'`, `memoryDomainsDir: 'memories/domains'`, `memoryDomainsOverviewFile: 'memories/domains/overview.md'`, `memoryWorkDir: 'memories/work'`, `memoryWorkOverviewFile: 'memories/work/overview.md'` |
| `src/server/shared/dotagents/dotagents-memory.schema.ts` | Adicionar `PreCompact` (`context_compression_before`) e `SessionReset` (`session_reset`) em `DotAgentsMemoryHookEventSchema`; adicionar `retention_days` em `MemoryRetentionConfigSchema` |
| `src/server/shared/dotagents/dotagents-plural-migration.ts` | Remover bypass antigo de `.agents/memory/BRIEF.md` e `facts/*.txt` (layout v0 usa `.agents/memories/` + `.agents/facts/*.md`) |
| `src/server/lilka/memories/domain/services/dotagents-memory-files.service.ts` | Ler/escrever fatos em `{scopeRoot}/facts/*.md`, `memories/brief.md`, `memories/domains/`, `memories/work/overview.md` + `memories/work/*.md` |
| `src/server/lilka/memories/domain/services/dotagents-consolidation.service.ts` | Alinhar para `facts/*.md`, `memories/brief.md` (nunca mutando `agents.md`), `memories/domains/`, `memories/work/`, checkpoint e retenção segura (sem `chronicles/`) |
| `src/server/lilka/memories/domain/services/dotagents-external-memory-import.service.ts` | Importar regras externas para `memories/brief.md` (não mutando `agents.md` sem ação explícita) e históricos importados para `memories/work/` + atualizar `memories/work/overview.md` |
| `src/server/lilka/memories/inbound/routers/memory.router.ts` & `memory.dto.ts` | Alinhar `readMemoryTree` para ler `facts/`, `memories/domains/` e `memories/work/overview.md` (mantendo compatibilidade da UI `NativeMemoryPanel`) |
| `src/server/lilka/messages/domain/services/dotagents-memory-hook-runtime.service.ts` | Alinhar constantes de layout ao novo `DOTAGENTS_LAYOUT` para zero quebra de compilação/testes |

## 4. Riscos e Pontos de Atenção

1. **Concorrência no `Stop` não-bloqueante:** dois turnos seguidos podem disparar o Extrator e o Consolidador em paralelo no mesmo escopo. Solução: lock atômico por arquivo em `_facts.ts` (append + checkpoint + prune) e lock por escopo em `_consolidation.ts`.
2. **Loop recursivo em chamadas de modelo dos hooks:** Extrator e Consolidador chamam `ctx.supportModel ?? ctx.model`. Solução: envolver toda chamada em `withInternalExecution()` (`LILKA_INTERNAL=1` e `DOTAGENTS_INTERNAL=1`) e validar bypass no topo de `ScopedLifecycleSink`, `DotAgentsTsHookExecutorService` e de cada hook.
3. **Cache de sessão em conversas multi-turno após compactação:** `session_start` dispara no início do run, enquanto `Compact`/`PreCompact`/`SessionReset` ocorrem no meio da conversa. Solução: `session_start` injeta e preenche o cache; `user_message_before` verifica cache-miss e reinjeta automaticamente após qualquer reset de cache, além de casar `triggers` no prompt.
4. **Paridade de contratos e testes:** adicionar `session_reset` em `HookEventNameSchema` impacta `hook-contracts.test.ts`, `resolve-event-name.test.ts`, `hook-moments.ts`, `hook-moments.test.ts` e os 3 arquivos i18n (`en.ts`, `pt.ts`, `es.ts`). Todos estão mapeados para atualização sincronizada.
