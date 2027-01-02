# Profiling: Agent Multi-Model Slots, Auto-Exposed Media Toolsets & System 1 Hooks

## 1. Objetivo

Levantar a infraestrutura existente no Lilka, o estado da arte em otimização de contexto e System 1 (Decision Models), e o *blast radius* técnico para unificar três frentes complementares:

1. **Multi-Model Slots no Agente:** permitir configurar `support`, `decisions` (System 1) e slots multimodais (`image`, `vision`, `audio`, `audioInput`, `video`, `videoInput`, `transcription`, `embeddings`) diretamente no agente, alimentando hooks e tools em cascata (`Hook/Tool > Agent > Console`).
2. **Auto-Exposição de Toolsets de Capacidades/Mídia:** quando um agente possui slots de mídia/capacidade habilitados, o harness expõe automaticamente o toolset correspondente (`media-image`, `media-video`, `media-audio`, `ai`, `semantic`, `decisions`) via Progressive Discovery sem exigir agentes separados.
3. **Hooks com System 1 (`ctx.decisions`) para Erro de Tool e Pruning de Histórico:** triagem rápida em `tool_calling_error` e poda não-destrutiva de `thinking/reasoning` e `tool_result` antigos antes da compactação completa, preservando prompt cache (KV-cache) por histerese de *watermarks*.

---

## 2. Estado Atual do Repositório (Ground Truth)

### 2.1 Infraestrutura de Modelos e Slots já Existente

O Lilka já possui quase toda a camada canônica de tipos, clientes de runtime, mapeamento de tools e UI para os 11 slots de modelo:

| Camada | Artefato | O que já existe |
| :--- | :--- | :--- |
| **SDK / Contratos** | `src/shared/dotagents-sdk/context.types.ts` | `DotAgentsModelsConfig` com 11 slots (`model`, `support`, `decisions`, `embeddings`, `transcription`, `image`, `vision`, `audio`, `audioInput`, `video`, `videoInput`) e `DotAgentsContext` expondo `ctx.model`, `ctx.supportModel`, `ctx.decisions`, `ctx.image`, `ctx.vision`, `ctx.audio`, `ctx.audioInput`, `ctx.video`, `ctx.videoInput`, `ctx.transcription`, `ctx.embeddings`. |
| **Defaults Globais (Console)** | `src/shared/models/capability-defaults.schema.ts` | `CAPABILITY_MODEL_SLOTS` (9 slots) persistidos em `UserSettingsEntity.defaultCapabilityModels`. |
| **Mapeamento Slot -> Tool Pack** | `src/shared/models/model-pipeline-tasks.ts` (L384–537) | `SLOT_PRIMARY_PACK` e `TOOL_CAPABILITY_REQUIREMENTS` já mapeiam todos os 9 slots para packs e slugs exatos (`media-image`: `generate_image`, `edit_image`, `analyze_image`, `describe_image`, `compare_images`; `media-audio`: `generate_speech`, `generate_audio`, `analyze_audio`; `media-video`: `generate_video`, `analyze_video`; `ai`: `transcribe_audio`, `transcribe_video`; `semantic`: `embed_text`, `semantic_rank`; `decisions`: `decide_predicate`, `decide_choice`, `decide_score`, `decide_batch_rank`). |
| **Packs de Tools Semeados** | `src/server/lilka/tools/outbound/seed/dotagents-media-{image,audio,video}-tools.data.ts`, `dotagents-decisions-tools.data.ts`, `dotagents-semantic-tools.data.ts` | Todas as tools `defineTool` já estão implementadas, consomem `ctx.image`/`ctx.video`/`ctx.audio`/`ctx.decisions` e possuem grupos registrados em `tool-groups.seed.ts` e `tool-search.engine.ts`. |
| **Factory de Runtime** | `src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts` | Ponto único (`DotAgentsRuntimeContextFactory.build`) chamado apenas por `DotAgentsTsHookExecutorService` (L130) e `DotAgentsToolLoaderService` (L342). Ambos já fornecem `agentId` e `agentName`. |
| **UI Reutilizável** | `src/client/lilka/features/workshop/components/ResourceModelsSelectorPanel.tsx` | Painel completo para selecionar os 11 slots de `DotAgentsModelsConfig` com suporte a fallback do Console (`default`/`inherit`) e desabilitação explícita (`disabled`). |
| **Evolução de Schema SQLite** | `src/server/lilka/bootstrap/initialize-lilka-data-source.ts` (L50–64) | Adiciona automaticamente novas colunas anuláveis via `ALTER TABLE ... ADD COLUMN` sem recriar tabelas. |

### 2.2 Lacunas Identificadas por Frente

#### Frente 1 — Agente não carrega slots de modelos
- `AgentEntity` (`src/server/lilka/agents/domain/entities/agent.entity.ts`) possui apenas `model`, `fallbackModelIds` e `executionSequence`. Não possui coluna de slots de capacidade (nem sequer persiste `supportModel`, que hoje só existe em `AGENT.md` / `PortableAgentCodec`).
- **Colisão de nomenclatura detectada em `AGENT.md`:** em `src/server/shared/dotagents/dotagents-schemas.ts` (L155–157), o frontmatter de agente já usa `model:` (backend único) e `models:` (`z.array(DotAgentsBackendEntrySchema)` para a fila de fallback `executionSequence`), além de `support_model:`. Portanto, o novo campo deve se chamar **`capabilityModels`** em `AgentEntity` / DTOs e **`capability_models`** no frontmatter de `AGENT.md`, mantendo `support_model` sincronizado com `capability_models.support` por retrocompatibilidade.
- **Guardrail de campos legados:** `CreateAgentSchema` e `UpdateAgentSchema` (`src/server/lilka/agents/inbound/dtos/agent.dto.ts`) rejeitam explicitamente chaves antigas removidas (`decisionModelId`, `decisionMode`, `decisionPolicy`, `executionStrategy`, `cognitivePolicy`). Usar `capabilityModels` (alinhado a `UserSettingsEntity.defaultCapabilityModels` e `DotAgentsModelsConfig`) evita colisão com campos legados.
- `DotAgentsRuntimeContextFactory.build` salta direto de `input.models` (hook/tool override) para `UserSettingsEntity.defaultCapabilityModels` (Console) e `ProjectEntity.systemOneSettings`, ignorando qualquer configuração do agente.

#### Frente 2 — Tools de mídia/capacidade não são auto-expostas
- `ToolSetBuilderAdapter.buildToolSet` (`src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts`) constrói `progressiveNames` exclusivamente a partir de `ToolCallPermissionEntity` (permissões explícitas gravadas no banco) e `projectToolsAccess`.
- Mesmo que um agente configure um modelo em `capabilityModels.image` ou `capabilityModels.video`, ele não enxerga `generate_image`/`generate_video` no `search_tools` até que o usuário conceda manualmente as permissões do pack `media-image`/`media-video`.
- Em contrapartida, auto-expor sem critérios violaria *least privilege*: agentes read-only (auditores/pesquisadores) ou tarefas de curadoria (`curationAllowed`) não podem receber ferramentas generativas/pagas por herança silenciosa do Console.

#### Frente 3 — `tool_calling_error` passivo e ausência de Pruning não-destrutivo de Histórico
- **Erros de Tool (`tool_calling_error`):**
  - `ToolSetBuilderAdapter` (`tool-set-builder.adapter.ts:865–950`) já invoca `tool_calling_error` tanto em falhas estruturadas (`finalizeLifecycleToolResult`) quanto em exceções (`handleLifecycleToolException`), e `DotAgentsTsHookExecutorService.applyHookResult` (L663–678) já suporta `fallbackOutput` (marcando `toolRecovered = true` e substituindo `toolOutput`).
  - Porém, em falhas estruturadas (quando a tool retorna `{ success: false, error: ... }` sem lançar exceção), o hook atual `diagnose_tool_failure` apenas faz `ctx.log.warn` — a triagem não chega ao agente nem aplica *circuit-breaker* de loop de erro repetido. Além disso, `tool_calling_error` não recebe o histórico de falhas recentes da mesma tool para detectar loop, nem permite anexar orientação estruturada sem sobrescrever o código de erro real.
- **Pruning de Histórico antes da Compactação:**
  - `ConversationHistoryWindowService.bound` (`src/server/lilka/messages/domain/services/conversation-history-window.service.ts`) e `AiAdapter.toModelMessages` (`src/server/lilka/messages/outbound/adapters/ai.adapter.ts:1434–1600`) enviam integralmente todos os blocos `reasoning` e `tool-result` de turnos anteriores até que o limite da janela exclua mensagens inteiras ou dispare `MidGenerationCompactionService` (compactação destrutiva com LLM).
  - `AiStreamMapper.buildStreamResult` (`src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts:191`) já utiliza `prepareStep` do AI SDK, que aceita retorno `{ messages }` para ajustar o histórico entre steps dentro do mesmo turno sem mutar o banco SQLite.
  - Hoje não existe um evento de lifecycle no catálogo `DOTAGENTS_HOOK_EVENTS` / `HookEventNameSchema` voltado a **projeção/poda não-destrutiva do histórico de saída** (`history_before_send` / `context_prune`).

---

## 3. Pesquisa de Mercado & Consequências de 2ª Ordem

### 3.1 Observation Masking & Dynamic Context Pruning
- **JetBrains Research (*The Complexity Trap*, NeurIPS 2025 DL4Code):** ~84% dos tokens em trajetórias de coding agents vêm de saídas de tools (`tool_result`). Mascarar observações antigas com placeholders curtos (*Observation Masking*) igualou ou superou sumarização por LLM em resolução de tarefas, reduzindo custo em ~50% e evitando a perda de sinais de parada causados por resumos suaves demais.
- **Anthropic Context Editing (`clear_tool_uses_20250919`, `clear_thinking_20251015`):** mantém os últimos $N$ turnos/blocos de *thinking* e *tool results* intactos, limpa blocos mais antigos quando o contexto cruza um limiar (`trigger`) até liberar um mínimo (`clear_at_least`), preservando a estrutura de protocolo (`tool-call` + `tool-result` pareados).
- **OpenCode Dynamic Context Pruning (DCP):** opera apenas na projeção enviada ao provedor (histórico persistido permanece intacto); aplica estratégias determinísticas primeiro (deduplicação de `file_read` repetido do mesmo arquivo, poda de inputs gigantes de tool calls com erro já antigo, remoção de `reasoning` antigo) antes de recorrer a classificação.

### 3.2 System 1 (Decision Models) em Hooks
- **TypeSafe Jev / Decisions API (`ctx.decisions`):** executa classificações fechadas (`predicate`, `choice`, `score`, `askMany`) em ~50–100 ms sem decodificação autoregressiva de tokens, com paralelismo em lote (`askMany`).
- **Caso de uso 1 — Triagem de `tool_calling_error`:** `ctx.decisions.choice` classifica a falha em categorias acionáveis (`transient_retry`, `arg_fixable`, `missing_prerequisite`, `loop_detected`, `hard_blocker`) em latência desprezível. Se o log de erro exceder 4 KB, `ctx.supportModel` destila o output mantendo obrigatoriamente `exitCode`, comando/arquivo e linhas de erro originais.
- **Caso de uso 2 — Seleção de `tool_result` para mascarar:** após a poda determinística, `ctx.decisions.askMany` avalia os `tool_result` antigos restantes (`keep` vs `mask`) com base na relevância para o objetivo atual do turno.

### 3.3 Restrições Críticas de 2ª Ordem (Invariantes Obrigatórias)
1. **Proteção de KV-Cache / Prompt Cache (Histerese):** podar mensagens antigas a cada turno invalida o prefixo de prompt cache do provedor (Anthropic/OpenAI/Gemini), podendo *aumentar* custo e latência em vez de reduzir. A poda **só dispara** ao cruzar o *high watermark* (ex.: 58% da janela efetiva) e poda em lote até o *low watermark* (ex.: 38%), mantendo os últimos $N$ turnos intocados e registrando um *watermark cursor* em memória por conversa para não oscilar turno a turno.
2. **Projeção Não-Destrutiva:** o SQLite (`MessageEntity`, `streamParts`) nunca é alterado pelo pruning. A transcrição na UI, auditoria e re-leitura continuam 100% íntegras.
3. **Invariante de Protocolo:** nunca remover `tool-call` deixando `tool-result` órfão ou vice-versa; sempre substituir o conteúdo do `tool-result` por um placeholder compacto (`[pruned tool_result: <toolName> (<chars> chars) — re-read if needed]`).
4. **Sem Mascarar Sinais de Erro Reais:** na triagem de `tool_calling_error`, preservar sempre `error.code`, `exitCode` e mensagem primária; nunca reescrever uma falha como sucesso (`success: true`), apenas enriquecer com diagnóstico estruturado (`triage`) e acionar bloqueio/aviso quando `loop_detected`.
5. **Least Privilege na Auto-Exposição de Mídia:** somente slots configurados explicitamente no `Agent.capabilityModels` (valor diferente de `undefined` e `'disabled'`) disparam auto-exposição de tools; herança silenciosa do Console alimenta hooks/tools já autorizados, mas **não** injeta novas tools de geração em agentes que não optaram por elas.

---

## 4. Mapa de Blast Radius

| Área | Arquivos Impactados |
| :--- | :--- |
| **Shared / SDK** | `src/shared/dotagents-sdk/define-hook.ts`, `src/shared/dotagents-sdk/context.types.ts`, `src/server/shared/hooks/hook-contracts.ts`, `src/shared/models/capability-defaults.schema.ts` (schema Zod compartilhado para `DotAgentsModelsConfig`), `src/shared/models/model-pipeline-tasks.ts` (helper de derivação slot -> tools) |
| **Agentes (DB, DTO, UseCases, Portable)** | `src/server/lilka/agents/domain/entities/agent.entity.ts`, `src/server/lilka/agents/inbound/dtos/agent.dto.ts`, `src/server/lilka/agents/domain/use-cases/{create,update,copy-agent-to-project}.use-case.ts`, `src/server/shared/dotagents/dotagents-schemas.ts`, `src/server/shared/portable/{portable-resource.schemas.ts,portable-resource.codecs.ts}`, `src/server/lilka/harness/portable-resources/portable-configuration-projection.service.ts` |
| **Context Factory & Tool Discovery** | `src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts`, `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts`, `src/server/lilka/messages/outbound/adapters/ai.adapter.ts`, `src/server/lilka/messages/domain/services/tool-set-builder.service.ts` |
| **History Projection & Hook Runtime** | `src/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service.ts`, `src/server/lilka/messages/domain/services/stable-agent-lifecycle.ts`, `src/server/lilka/messages/domain/services/history-pruning-projection.service.ts` (novo), `src/server/lilka/messages/outbound/adapters/ai.adapter.ts`, `src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts` |
| **Hookpack `lilka-hooks`** | `src/server/lilka/hooks/outbound/packs/lilka-hooks/{helpers-pruning.data.ts,hooks.data.ts,index.ts}` |
| **UI (Workshop Agent Editor)** | `src/client/lilka/features/workshop/editors/agents/AgentRuntimeSection.tsx` (reaproveitando `ResourceModelsSelectorPanel.tsx`), formulário/estado do editor de agente e `src/client/lilka/trpc/server.ts` (via `bun run generate`) |
| **Testes** | Novos testes unitários e de integração cobrindo cascata de modelos, auto-exposição de mídia + guardrails, triagem S1 em `tool_calling_error` e pruning não-destrutivo com histerese de KV-cache. |
