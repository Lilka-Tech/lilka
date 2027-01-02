# Findings & Walkthrough: Agent Multi-Model Slots, Auto-Exposed Media Toolsets & System 1 Hooks

## Resumo da Entrega

As 3 frentes descritas em [plan.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/agent-model-slots-and-s1-hooks/plan.md) foram implementadas e validadas de ponta a ponta sobre o contrato nativo de hooks e ferramentas do Lilka.

### Frente 1 — Multi-Model Slots no Agente (`Agent.capabilityModels`)
- **Schema compartilhado e cascata (`src/shared/models/capability-defaults.schema.ts`):** adicionados `AgentCapabilityModelsSchema`, `NullableAgentCapabilityModelsSchema`, `normalizeAgentCapabilityModels` e `resolveCascadedModelSlot` (`Hook/Tool > Agent > Console`, respeitando `'disabled'` como barreira de herança e `'inherit'`/`'default'`).
- **Persistência, DTOs e Use Cases:** coluna `capabilityModels` adicionada em `AgentEntity` (`src/server/lilka/agents/domain/entities/agent.entity.ts`), exposta em `CreateAgentSchema`/`UpdateAgentSchema`/`AgentResponseSchema` (`src/server/lilka/agents/inbound/dtos/agent.dto.ts`), normalizada em `CreateAgentUseCase`/`UpdateAgentUseCase` e preservada em `CopyAgentToProjectUseCase`. Os campos legados (`decisionModelId`, `decisionMode`, `decisionPolicy`) permanecem bloqueados.
- **Portabilidade `.agents/agents/{slug}/AGENT.md`:** adicionado `capability_models` em `DotAgentsAgentFrontmatterSchema` (`src/server/shared/dotagents/dotagents-schemas.ts`) e `PortableAgentConfigSchema`/`PortableAgentCodec` (`src/server/shared/portable/portable-resource.{schemas,codecs}.ts`) + `PortableConfigurationProjectionService`, sem colidir com `models: []` (fila de fallback) e mantendo `support_model` sincronizado com `capability_models.support`.
- **Runtime Context Factory (`src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts`):** `DotAgentsRuntimeContextFactory.build` agora resolve `agentModels` (recebido diretamente no scope ou carregado de `AgentEntity.capabilityModels`) e aplica a cascata `Hook/Tool > Agent > Console` a todos os 10 slots (`support`, `decisions`, `embeddings`, `transcription`, `image`, `vision`, `audio`, `audioInput`, `video`, `videoInput`).
- **UI Workshop (`ResourceModelsSelectorPanel.tsx` & `AgentRuntimeSection.tsx`):** `ResourceModelsSelectorPanel` agora suporta `resourceKind="agent"` e `excludeSlots={['model']}`, integrado diretamente em `AgentRuntimeSection` com preview dos packs/tools auto-expostos e tipos tRPC regenerados (`src/client/lilka/trpc/server.ts`).

### Frente 2 — Auto-Exposição de Toolsets de Mídia via Progressive Discovery
- **Derivação declarativa (`src/shared/models/model-pipeline-tasks.ts`):** `resolveAutoExposedCapabilityTools` usa `TOOL_CAPABILITY_REQUIREMENTS` como fonte única da verdade para mapear `image`, `vision`, `audio`, `audioInput`, `video`, `videoInput`, `transcription` e `embeddings` para seus toolsets (`media-image`, `media-audio`, `media-video`, `ai`, `semantic`).
- **Regras confirmadas de segurança e least privilege (`ToolSetBuilderAdapter` & `AiAdapter`):**
  - Somente slots configurados explicitamente no `Agent.capabilityModels` (diferentes de `undefined` e `'disabled'`) disparam auto-exposição — herança silenciosa do Console não injeta tools.
  - `decisions` alimenta exclusivamente hooks internos (`ctx.decisions`); tools `decide_*` permanecem sob permissão explícita.
  - Respeita `curationAllowed`, `supportsTools === false`, `toolUseMode === 'disabled'`, listas `deniedToolNames`/`deniedToolPacks` e agentes read-only (liberando `analyze_*`/`describe_*`/`compare_*` e bloqueando `generate_*`/`edit_*`).
  - Todas as tools auto-expostas entram exclusivamente via Progressive Discovery (`search_tools` / `execute_tool`), com uma linha operacional curta em `AiAdapter.buildPromptContext` sinalizando os packs ativos.

### Frente 3 — Hooks System 1 (`tool_error_triage` e `context_history_pruner`)
- **Novo evento de lifecycle `context_history_prune`:** registrado em `DOTAGENTS_HOOK_EVENTS` (`src/shared/dotagents-sdk/define-hook.ts`), `HookEventNameSchema`/`EFFECTS_BY_EVENT` (`src/server/shared/hooks/hook-contracts.ts`), `resolveEventName` (`stable-agent-lifecycle.ts`), `DotAgentsTsHookExecutorService`, guia de efeitos/momentos e traduções `pt`/`en`/`es`.
- **Projeção não-destrutiva (`src/server/lilka/messages/domain/services/history-pruning-projection.service.ts`):** extrai candidatos (`reasoning`, `tool-result`, `tool-call-input`), executa `context_history_prune` e aplica `drop_reasoning`, `mask_tool_result` e `compact_tool_input` em cópia rasa do `ModelMessage[]` sem mutar o histórico persistido no SQLite e preservando pares `tool-call`/`tool-result`. Conectado tanto na entrada do turno (`AiAdapter`) quanto entre steps multi-tool (`AiStreamMapper` via `prepareStep`), antes da compactação completa.
- **Hooks no pack nativo `lilka-hooks` (`helpers-pruning.data.ts` + `hooks.data.ts`):**
  - `guard_destructive_shell` (`tool_calling_before`): mesclado do antigo `default-safety` diretamente em `lilka-hooks`, bloqueando comandos destrutivos irreversíveis por regex e via `ctx.decisions.predicate`.
  - `tool_error_triage` (`tool_calling_error`): substitui o legado `tool_error_advisor` e `lilkagent-tool-failure-default` (suprimido em `ScopedLifecycleSink` quando `lilka-hooks` está ativo), classifica falhas via `ctx.decisions.choice` com *circuit-breaker* de loop e destila logs > 4 KB via `ctx.supportModel`.
  - `context_history_pruner` (`context_history_prune`): aplica histerese de KV-cache (*high watermark* 58%, alvo 38%, janela protegida nos últimos 2 turnos ou 4 steps mid-turn), Estágio 1 determinístico e Estágio 2 via `ctx.decisions.askMany` (`keep` vs `mask`).
- **Unificação como pack único default do `lilkagent`:**
  - `DotAgentsHooksSeed` agora semeia exclusivamente `lilka-hooks` (sincronizando helpers/hooks faltantes em instalações existentes via `syncOfficialHookPack`) e aposenta diretórios legados não customizados de `default-safety`.
  - `GlobalDefaultAgentSeed` e `ProjectLilkagentSeedService` garantem a criação do `AGENT.md` do `lilkagent` quando ausente, migram automaticamente `hook_pack: default-safety` -> `lilka-hooks` e plugam `lilka-hooks` por padrão no `lilkagent` global e de projeto.

---

## Evidências de Validação

| Gate | Comando / Escopo | Resultado |
| :--- | :--- | :--- |
| **tRPC Codegen** | `rtk bun run generate` | OK (51 routers, 532 procedures em `server.ts`) |
| **Typecheck** | `rtk bun run typecheck` (`tsc --noEmit`) | 0 erros |
| **Lint & Format** | `rtk bunx biome check --config-path src/infrastructure/repo/configs/biome.json` (26 arquivos alterados/criados) | 0 erros |
| **Testes Novos (3 frentes)** | `test/integration/server/lilka/hooks/agent-model-slots-and-s1-hooks.integration.test.ts` | 7/7 passaram |
| **Regressão `lilka-hooks` & TS Hooks** | `lilka-hooks-memory.integration.test.ts`, `dotagents-ts-hooks.integration.test.ts`, `dotagents-workspace-smoke.integration.test.ts`, `test/unit/server/shared/portable/`, `test/unit/server/lilka/agents/` | 140/141 passaram (única falha pré-existente em `generate-task-step-message.use-case.ts:705` de alteração não-commitada de outro agente em `streamIdlePauseTracker.clearInFlightTools`) |
