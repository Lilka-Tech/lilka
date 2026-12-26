# Findings e Walkthrough — Hookpack `lilka-hooks` (Memória `.agents` / `dotagents`)

## 1. O que foi implementado

### 1.1 Extensões nativas no SDK e runtime de hooks (sem reescrever o sistema existente)
- **`src/shared/dotagents-sdk/define-hook.ts` e `context.types.ts`:**
  - Adicionado suporte a `async?: boolean` em `defineHook` para execução em background não-bloqueante.
  - Adicionado `appendContext` ao retorno de `tool_calling_before`, permitindo injeção determinística de domínios e skills casados por `globs`/`triggers` na própria chamada de ferramenta.
  - Enriquecido o payload de `agent_message_after` e `session_end` com `userPrompt`, `assistantText` e `toolEvents`, além de `workspace.subprojects` e `session.userName` no `DotAgentsContext`.
- **`src/server/shared/hooks/hook-contracts.ts`:** liberado o efeito `context.append` em `tool_calling_before`.
- **`src/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service.ts`:**
  - Suporte a hooks `async: true` com fila rastreável (`waitForPendingAsyncHooks()`).
  - Curto-circuito imediato quando `LILKA_INTERNAL=1` ou `DOTAGENTS_INTERNAL=1`.
  - Enriquecimento automático do turno (`userPrompt`/`assistantText`) via `state` ou histórico recente da conversa.
  - Correção de bug real no executor: `contentRef` de `context.append` e `context.replace` passou a ser limitado a 512 chars para respeitar `HookEffectSchema`, mantendo o conteúdo completo intacto em `state.context.sections` e `dotAgentsAppendedContext`.
- **`src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts`:**
  - Curto-circuito imediato com `LILKA_INTERNAL=1` ou `DOTAGENTS_INTERNAL=1`.
  - Quando `lilka-hooks` está ativo no agente, suprime `DotAgentsMemoryHookRuntime` e ações SQLite legadas de memória/chronicles (`memory-extraction`, `project-chronicles`, `agents-md`, `user-memory`, `project-memory`).
- **`src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts` e `acp-workspace-bridge.ts`:** entregam `dotAgentsAppendedContext` retornado por `tool_calling_before` como `injectedMemoryContext` junto ao resultado da ferramenta.
- **`src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts`:** popula `workspace.subprojects` e `session.userName`.
- **`src/server/lilka/messages/domain/services/mid-generation-compaction.service.ts`:** propaga `conversationId`, `agentId` e `taskId` nos eventos de `context_compression_after`.
- **`src/server/shared/dotagents/dotagents-plural-migration.ts`:** protege `.agents/memory/` com layout `lilka-hooks` (`BRIEF.md`, `work/history.md`, `facts/*.txt`) contra renomeação automática para `.agents/memories/`.
- **`src/server/shared/portable/portable-resource.schemas.ts`, `portable-resource.codecs.ts` e `portable-configuration-projection.service.ts`:** preservam `hook_pack` e `support_model` no round-trip de `agent.md`.

### 1.2 Hookpack `lilka-hooks` no formato nativo
Definido em `src/server/lilka/hooks/outbound/packs/lilka-hooks/` (`helpers-core.data.ts`, `helpers-memory.data.ts`, `hooks.data.ts`, `index.ts`), sem `pack.json`, registrado em `OFFICIAL_HOOK_PACKS`, semeado em `~/.agents/hooks/lilka-hooks/` por `DotAgentsHooksSeed` e vinculado via `hook_pack: lilka-hooks` ao `lilkagent` em `GlobalDefaultAgentSeed` e `ProjectLilkagentSeedService`:

- **`session_context_injection.ts` (`user_message_before`):** resolve `Subprojeto > Projeto > Usuário`, injeta `agents.md` de todos os escopos com cabeçalho explícito de precedência (técnico: `Subprojeto > Projeto > Usuário`; estilo pessoal/comunicação: `Usuário`, salvo convenção explícita do repositório), `memory/BRIEF.md`, `memory/domains/overview.md`, catálogo de skills (`description`) e documentos casados por `triggers` no prompt.
- **`pre_tool_memory_guard.ts` (`tool_calling_before`):** cruza `globs`/`triggers` dos frontmatters na ordem `Subprojeto > Projeto > Usuário` (removendo frontmatter para o agente não fazer triagem manual), respeita o cache de leituras da sessão e aplica bloqueio de edição de código quando `work.enforce_artifacts: true` sem demanda preenchida (`investigation.md`, `direction.md`, `tasks.md`) em `memory/work/{slug}/`.
- **`compact_reset_cache.ts` (`context_compression_after`):** limpa o cache de leituras da sessão para forçar reinjeção defensiva após compactação.
- **`extract_facts.ts` (`agent_message_after`, `async: true`) e `extract_tool_facts.ts` (`tool_calling_after`, `async: true`):** extração esparsa via `ctx.supportModel ?? ctx.model` (com fallback determinístico), deduplicação obrigatória via `rg` (com fallback FS) contra memória (`agents.md`, `BRIEF.md`, `domains/`, `facts/`, `work/{slug}/` e importados) e `skills/`, e roteamento exclusivo para `memory/facts/YYYY-MM-DD.txt` (usuário) ou `memory/facts/YYYY-MM-DD-{usuario}.txt` (projeto/subprojeto) em TXT puro append-only.
- **`update_work_history.ts` (`agent_message_after`, `async: true`):** atualiza `memory/work/history.md` no escopo ativo e em `~/.agents/memory/work/history.md` respeitando o teto `work.history_max_bytes` (truncamento FIFO).
- **`consolidate_memory.ts` (`session_end`, `async: true`):** processa linhas novas após `# consolidated-until: HH:MM`, classifica (`DESCARTAR`, `BEHAVIOR`, `SKILL`, `DOMAIN`), aplica atualizações cirúrgicas com Axiomas `[AXI-XX]` em `domains/{entidade}/{evento}.md` (atualizando `overview.md` somente com impacto estrutural), regenera `memory/BRIEF.md` curto e atualiza o checkpoint sem criar `chronicles/`, `entity.md` ou `events.jsonl`.

### 1.3 Importação sob demanda (`import-memory`, sem hook de build)
- Serviço determinístico compartilhado: `src/server/lilka/memories/domain/services/dotagents-external-memory-import.service.ts`.
- Script executável: `scripts/import-memory.ts`.
- Subcomando CLI: `lilka import-memory` (`src/cli/commands/import-memory.ts`, `src/cli/main.ts`).
- Endpoint tRPC: `memory.importExternalMemories` (`memory.router.ts`, `memory.dto.ts`, `src/client/lilka/trpc/server.ts`).
- Tool sob demanda do `lilkagent`: `import_memory` (`dotagents-hook-pack-tools.data.ts`, `dotagents-capability.service.ts`, `tool-search.engine.ts`).

## 2. Achados Técnicos Relevantes durante a Validação
1. **Estouro de `contentRef` (> 512 chars) em `DotAgentsTsHookExecutorService`:** o schema `HookEffectSchema` limitava `contentRef` a 512 caracteres, o que quebrava qualquer hook TS cujo `appendContext` ultrapassasse 512 bytes. Corrigido limitando o `contentRef` de rastreamento sem truncar o texto injetado.
2. **Condição de corrida entre `update_work_history` e `extract_facts`:** rodando ambos `async` em `agent_message_after`, o resumo recém-gravado em `work/history.md` podia fazer `isFactDuplicated` descartar um fato legítimo do próprio turno. Corrigido excluindo o log rotativo `history.md` do corpus de deduplicação (mantendo `work/{slug}/*.md`, `work/imported-*.md`, `facts/`, `domains/`, `BRIEF.md`, `agents.md` e `skills/`).

## 3. Validação Executada
- `bun run generate` — artefatos tRPC regenerados com sucesso.
- `bun run typecheck` (`tsc --noEmit`) — 0 erros.
- `biome check` nos novos arquivos — 0 erros e 0 warnings.
- Suíte de testes (`lilka-hooks-memory.integration.test.ts` + regressões de hooks, memória, migração plural, CLI, script tools e guardrail de terminologia) — 129/129 testes passando.
