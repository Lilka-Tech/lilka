# Findings e Walkthrough — Sistema de Memória, Skills e Hooks (`.agents/` e `~/.agents/`)

## 1. O que foi implementado

### 1.1 Extensões no SDK, Contratos e Runtime de Lifecycle
- **`src/shared/dotagents-sdk/define-hook.ts` e `src/server/shared/hooks/hook-contracts.ts`:**
  - Adicionado o evento de primeira classe `session_reset` em `DOTAGENTS_HOOK_EVENTS`, `DotAgentsHookEventMap`, `HookEventNameSchema` e `EFFECTS_BY_EVENT`.
  - Liberado `context.append` em `session_start` (`EFFECTS_BY_EVENT.session_start` e `DotAgentsHookEventMap.session_start`).
- **`src/server/lilka/messages/domain/services/stable-agent-lifecycle.ts`:**
  - Mapeado `boundary: 'context', operationKind: 'reset', phase: 'before'` para `session_reset`.
- **`src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts` e `src/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor.ts`:**
  - Adicionado buffer limitado `pendingSessionStartContext` no `ScopedLifecycleSink` (drenado por `ScopedConversationContextPlanExecutor`), entregando `appendContext` de `session_start` diretamente na montagem de contexto do prompt.
  - Adicionada checagem de anti-recursão via `AsyncLocalStorage` (`Symbol.for('lilka.hooks.dotagents.internalExecutionAls')`) junto a `LILKA_INTERNAL=1` / `DOTAGENTS_INTERNAL=1` tanto no sink quanto em `DotAgentsTsHookExecutorService`.
- **`src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts` e `acp-workspace-bridge.ts`:**
  - `buildBlockedHookResult` e `buildBridgeBlockedResult` passaram a anexar `injectedMemoryContext` ao retorno `HOOK_BLOCKED` quando `tool_calling_before` bloqueia e injeta contexto simultaneamente.
- **`src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts` e `src/server/lilka/conversations/domain/use-cases/delete-conversation.use-case.ts`:**
  - Emissão de `session_reset` no truncamento por `editFromMessageId` e no encerramento/exclusão de conversa.
- **Paridade de UI, i18n, codecs e schema:**
  - Atualizados `hook-moments.ts`, `useConsoleIntelligenceInventory.ts`, `MemoryHooksPanel.tsx`, `src/client/lilka/i18n/{en,pt,es}.ts`, `dotagents-hook-claude.codec.ts`, `dotagents-memory.schema.ts`, `hook-configuration.dto.ts` e `hook-configuration.router.ts` (com regeneração tRPC via `bun run generate`).

### 1.2 Hookpack `lilka-hooks` v2.0.0 (Memória, Skills e Agents Controlados por Hooks)
Definido em `src/server/lilka/hooks/outbound/packs/lilka-hooks/` (`helpers-core.data.ts`, `helpers-prompts.data.ts`, `helpers-skills.data.ts`, `helpers-memory.data.ts`, `helpers-evals.data.ts`, `hooks.data.ts`):

- **Layout canônico v0 por escopo (`Subprojeto > Projeto > Usuário`):**
  - `agents.md` — 100% controlado pelo usuário (somente leitura para os hooks).
  - `facts/YYYY-MM-DD[-{usuario}].md` — append-only atômico com lock cooperativo, checkpoint `<!-- consolidated-until: HH:MM:SS -->` e retenção segura removendo apenas linhas já consolidadas (e arquivos diários 100% consolidados além de `retention_days`).
  - `memories/brief.md` — automático, mantido pelo Consolidador (diretrizes aprendidas, domínios ativos, trabalho recente e ponteiros recorrentes).
  - `memories/domains/overview.md` e `memories/domains/{entidade}/{overview.md|{evento}.md}` — frontmatter `globs`/`triggers`, linguagem de negócio e axiomas `[AXI-XX]`.
  - `memories/work/overview.md` e `memories/work/{trabalho-feito-na-sessao}.md` — memória de trabalho consolidada por sessão.
  - `skills/{nome}/SKILL.md` — scaffold gerenciado pelos hooks com `scenarios/`, `scripts/`, `.env.example` e proteção `.gitignore` para `.env` e `skills/*/.env`.
- **Hooks do pack:**
  - `session_context_injection` (`session_start`) + `turn_context_reinject` (`user_message_before` para cache-miss pós-compact/reset e triggers no prompt): garante layout + `.gitignore` e injeta todos os `agents.md` com precedência explícita, `memories/brief.md`, `memories/domains/overview.md`, `memories/work/overview.md` e catálogo de `skills/`.
  - `pre_tool_memory_guard` (`tool_calling_before`): valida drift `.env.example` vs `.env` em scripts de skills (bloqueando sem vazar valores) e faz match de `globs`/`triggers` com `SessionReadCache` (bloqueia e injeta `injectedMemoryContext` em tools de mutação/execução; injeta sem bloquear em tools de leitura).
  - `pre_compact_reset_cache` (`context_compression_before`), `compact_reset_cache` (`context_compression_after`) e `session_reset_cache` (`session_reset`): limpam o cache de leituras da sessão.
  - `stop_memory_pipeline` (`agent_message_after`, `async: true`, não-bloqueante): roda o Extrator em background com flag anti-recursão (busca textual direta via `rg`/`grep` sobre `.agents/` + append atômico em `facts/`), atualiza `memories/work/overview.md` + `memories/work/{sessao}.md` e avalia gatilho híbrido do Consolidador (`>= 15` fatos pendentes ou `>= 10` min inativo).
  - `consolidate_memory` (`session_end`, `async: true`): flush final do Consolidador e retenção segura.
  - `extract_tool_facts` (`tool_calling_after`, `async: true`): extração esparsa de descobertas técnicas em tool outputs para `facts/*.md`.
- **Prompts internos (`_prompts.ts`) e busca textual direta (`_search.ts`):**
  - Prompts dedicados para Extrator, Consolidador e Consolidador de Trabalho (`memories/work/`).
  - Busca textual direta via `rg` (`ripgrep`), fallback `grep` e fallback FS sobre `.agents/` e `~/.agents/`, excluindo `.env`.

### 1.3 Alinhamento Compartilhado e Upgrade Automático de Pack Oficial
- Alinhados `dotagents-slug.ts`, `dotagents-plural-migration.ts`, `dotagents-memory-files.service.ts`, `dotagents-consolidation.service.ts`, `dotagents-external-memory-import.service.ts`, `scripts/import-memory.ts`, `memory.router.ts`, `dotagents-memory-hook-runtime.service.ts` e `dotagents-hook-pack-tools.data.ts`.
- Evoluído `DotAgentsHookLoaderService.syncOfficialHookPack` + `OfficialHookPackDefinition` (`retiredHooks`/`retiredHelpers`) para atualizar packs oficiais entre versões em um passo atômico sem perder hooks customizados do usuário.

## 2. Achados Técnicos Encontrados e Resolvidos na Validação

1. **Vazamento de `process.env.LILKA_INTERNAL` entre hooks `async: true` e chamadas concorrentes no turno principal:**
   - Um hook em background (`extract_tool_facts`) que mutava `process.env.LILKA_INTERNAL = '1'` durante I/O assíncrono podia suprimir `PreToolUse` de chamadas subsequentes na mesma event loop.
   - **Resolução:** isolamento por árvore assíncrona via `AsyncLocalStorage` (`withInternalContext` + verificação compartilhada no `ScopedLifecycleSink`, `DotAgentsTsHookExecutorService` e `_scopes.ts`), preservando propagação de `LILKA_INTERNAL=1` em subprocessos (`rg`/`grep`).
2. **Ordem de atualização em `syncOfficialHookPack` durante upgrade v1.0.0/v1.1.0 → v2.0.0:**
   - Ao sobrescrever helpers antes de retirar hooks aposentados que importavam helpers removidos (`_work-history.ts`), `readHookPack` falhava antes de concluir a limpeza de `index.ts`.
   - **Resolução:** detectar versão via leitura textual de `index.ts`, remover `retiredHooks`/`retiredHelpers` e gravar novos hooks + `index.ts` antes de invalidar cache e validar com `readHookPack`.

## 3. Evidências de Validação

- **Bootstrap ao vivo em `~/.agents/hooks/lilka-hooks/`:** upgrade v1.0.0 → v2.0.0 executado com sucesso (`DotAgentsHooksSeed.runBootstrap()`), 14 hooks ativos e arquivos aposentados removidos.
- **Testes de integração e contrato:**
  - `lilka-hooks-memory.integration.test.ts`, `lilka-hooks-evals.integration.test.ts`, `hook-contracts.test.ts`, `resolve-event-name.test.ts`, `hook-moments.test.ts`, `memory-runtime-and-storage.test.ts`, `dotagents-plural-migration.test.ts`, `tool-set-builder.adapter.test.ts`: **200/200 passando** (1.019 asserções).
  - Suíte ampliada de regressão de hooks, SDK e segurança (`dotagents-sdk.test.ts`, `dotagents-hook-codecs.test.ts`, `modules/hooks/`, `agent-model-slots-and-s1-hooks.integration.test.ts`, `dotagents-ts-hooks.integration.test.ts`, `harness-security-boundaries.test.ts`, `harness-stability-and-lines.test.ts`): **306/306 passando** (1.060 asserções).
- **tRPC + TypeScript:** `bun run generate && bun run typecheck` — 0 erros.
- **Lint (Biome):** `biome check --config-path src/infrastructure/repo/configs/biome.json` nos 39 arquivos alterados — 0 erros.
