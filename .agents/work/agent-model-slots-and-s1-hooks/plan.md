# Plano de Execução: Agent Multi-Model Slots, Auto-Exposed Media Toolsets & System 1 Hooks

## Visão Geral da Arquitetura

As três frentes formam um único pipeline coeso no Lilka:

```mermaid
flowchart LR
  Agent["AgentEntity.capabilityModels<br/>(AGENT.md + Workshop UI)"]
  Console["UserSettings.defaultCapabilityModels<br/>(Console Fallback)"]
  HookTool["Hook / Tool models<br/>(Override Local)"]

  HookTool --> Resolver["DotAgentsRuntimeContextFactory<br/>(Hook/Tool > Agent > Console)"]
  Agent --> Resolver
  Console --> Resolver

  Resolver --> Tools["ctx.image / ctx.video / ctx.audio<br/>ctx.vision / ctx.transcription"]
  Resolver --> Hooks["ctx.decisions (S1) + ctx.supportModel"]

  Agent --> Discovery["ToolSetBuilderAdapter<br/>(Auto-Expose via Progressive Discovery)"]
  Discovery --> MediaPacks["media-image / media-video / media-audio<br/>ai / semantic / decisions"]

  Hooks --> ErrorHook["tool_calling_error<br/>(S1 Triage + Loop Guard + Log Distill)"]
  Hooks --> PruneHook["context_history_prune<br/>(Deterministic + S1 Masking + Watermark)"]
  PruneHook --> Outbound["AiAdapter / prepareStep<br/>(Projeção Outbound — SQLite Intacto)"]
```

---

## Fase 1 — Multi-Model Slots no Agente (`Agent.capabilityModels`)

### Objetivo
Permitir que qualquer agente defina modelos dedicados por capacidade (`support`, `decisions`, `image`, `vision`, `audio`, `audioInput`, `video`, `videoInput`, `transcription`, `embeddings`) e alimente automaticamente hooks e tools em cascata.

### Alterações
1. **Schema compartilhado (`src/shared/models/capability-defaults.schema.ts`):**
   - Exportar `AgentCapabilityModelsSchema` (`DotAgentsModelsConfig` sem duplicar o slot primário `model`, aceitando model UUID, `provider/model`, `'default'`, `'inherit'` ou `'disabled'`).
   - Manter a rejeição explícita das chaves legadas (`decisionModelId`, `decisionMode`, `decisionPolicy`).
2. **Entidade, DTOs e Use Cases de Agente:**
   - Adicionar coluna `@ZodColumn({ type: 'simple-json', nullable: true }, NullableAgentCapabilityModelsSchema)` `capabilityModels?: DotAgentsModelsConfig | null` em `src/server/lilka/agents/domain/entities/agent.entity.ts` (migração automática via `initialize-lilka-data-source.ts`).
   - Expor `capabilityModels` em `CreateAgentSchema` e `UpdateAgentSchema` (`src/server/lilka/agents/inbound/dtos/agent.dto.ts`), além de normalização/cópia em `create-agent.use-case.ts`, `update-agent.use-case.ts` e `copy-agent-to-project.use-case.ts`.
3. **Portabilidade `.agents/agents/{slug}/AGENT.md`:**
   - Adicionar `capability_models` em `DotAgentsAgentFrontmatterSchema` (`src/server/shared/dotagents/dotagents-schemas.ts`) preservando `model` e `models` (array de fallback) intactos.
   - Sincronizar `support_model` <-> `capability_models.support` na leitura e escrita (`portable-resource.schemas.ts`, `portable-resource.codecs.ts`, `portable-configuration-projection.service.ts`) para retrocompatibilidade total.
4. **Cascata no `DotAgentsRuntimeContextFactory`:**
   - Em `src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts`, adicionar `agentModels?: DotAgentsModelsConfig | null` em `BuildDotAgentsContextInput` e fallback de leitura em `AgentEntity.capabilityModels` quando `input.agentId` for informado.
   - Implementar resolução pura por slot: `resolveEffectiveSlotRef(hookOrToolRef, agentRef)`:
     - Se `hookOrToolRef === 'disabled'` -> retorna `'disabled'` (bloqueia tudo).
     - Se `hookOrToolRef` é referência explícita -> usa `hookOrToolRef`.
     - Se `hookOrToolRef` é `undefined` ou `'inherit'` -> cai para `agentRef` (se `agentRef === 'disabled'`, bloqueia Console; se explícito, usa `agentRef`; se `'default'`/`undefined`, cai para Console/Project settings).
     - Se `hookOrToolRef === 'default'` -> vai direto ao Console default.
   - Aplicar a cascata a `support`, `decisions`, `embeddings`, `transcription`, `image`, `vision`, `audio`, `audioInput`, `video`, `videoInput`.
   - Passar `agent.capabilityModels` a partir de `AiAdapter`, `ToolSetBuilderAdapter` e `DotAgentsTsHookExecutorService` para evitar queries extras por tool call.
5. **Workshop UI (`AgentRuntimeSection.tsx`):**
   - Integrar `ResourceModelsSelectorPanel` em `src/client/lilka/features/workshop/editors/agents/AgentRuntimeSection.tsx` com uma prop `excludeSlots={['model']}` (já que o modelo principal/fallback continua no seletor dedicado do agente).
   - Agrupar visualmente em 3 blocos claros: **Suporte & Decisões (`support`, `decisions`)**, **Mídia (`image`, `vision`, `audio`, `audioInput`, `video`, `videoInput`)** e **Semântica & Transcrição (`transcription`, `embeddings`)**, com indicador de quais tools serão auto-expostas ao ativar cada slot.
   - Rodar `bun run generate` para atualizar `src/client/lilka/trpc/server.ts`.

### Validação da Fase 1
- Testes de integração da cascata (`Hook/Tool > Agent > Console`, incluindo `'disabled'` bloqueando herança e retrocompatibilidade de `support_model` em `AGENT.md`).

---

## Fase 2 — Auto-Exposição de Toolsets de Mídia e Capacidades pelo Harness

### Objetivo
Quando um agente possuir slots configurados em `capabilityModels`, disponibilizar automaticamente o toolset correspondente via Progressive Discovery (`search_tools` / `execute_tool`) sem exigir agentes separados nem inchar o prompt inicial.

### Regras de Exposição (Segurança e Least Privilege)
1. **Função pura de derivação (`src/shared/models/model-pipeline-tasks.ts`):**
   - Criar `resolveAutoExposedCapabilityTools(capabilityModels, options)` usando `TOOL_CAPABILITY_REQUIREMENTS` como fonte única da verdade:
     - `image` -> `generate_image`, `edit_image`
     - `vision` -> `analyze_image`, `describe_image`, `compare_images`
     - `audio` -> `generate_speech`, `generate_audio`
     - `audioInput` -> `analyze_audio`
     - `video` -> `generate_video`
     - `videoInput` -> `analyze_video`
     - `transcription` -> `transcribe_audio`, `transcribe_video`
     - `embeddings` -> `embed_text`, `semantic_rank`
     - `decisions` -> alimenta exclusivamente hooks e internos (`ctx.decisions`); tools `decide_*` permanecem sob permissão explícita.
2. **Critérios obrigatórios no `ToolSetBuilderAdapter` (`tool-set-builder.adapter.ts`):**
   - Só auto-expõe slots **explicitamente configurados no `agent.capabilityModels`** (valor presente e diferente de `'disabled'`; ou `'default'` quando o usuário explicitamente habilitou o slot no agente para seguir o Console). Um slot ausente (`undefined`) **não** auto-expõe tools mesmo que exista default global no Console.
   - Respeita rigorosamente:
     - `curationAllowed` (tarefas de curadoria ignoram auto-exposição).
     - `toolUseMode === AgentCapabilityMode.DISABLED` (nenhuma tool exposta).
     - `deny` explícito do agente (`AGENT.md` / lista de negação por slug ou pack).
     - Agentes puramente *read-only* (ex.: subagente/revisor sem ferramentas de escrita): se `readOnlyOnly` estiver ativo, permite apenas tools marcadas `readOnly: true` (`analyze_*`, `describe_*`, `compare_*`, `transcribe_*`), bloqueando `generate_*`/`edit_*`.
   - As tools derivadas entram exclusivamente em `progressiveNames` (catálogo de `search_tools` / `execute_tool`), preservando custo zero de tokens de schema até o agente precisar delas.
   - Adicionar uma linha curta e dinâmica no bloco operacional de `buildPromptContext` (`ai.adapter.ts`) informando quais capacidades de mídia estão ativas naquele agente (ex.: `Active media capabilities (discoverable via search_tools): media-image, media-audio`) para o agente saber que pode criar/analisar mídia sem alucinar ferramentas inexistentes.

### Validação da Fase 2
- Testes verificando: agente com `capabilityModels.image` descobre e executa `generate_image` sem permissão manual; `'disabled'` ou omitido não expõe; `curationAllowed`, `toolUseMode=DISABLED` e `deny` bloqueiam auto-exposição; agente read-only recebe `analyze_image` mas não `generate_image`.

---

## Fase 3 — Ponto de Lifecycle Não-Destrutivo para Pruning de Histórico

### Objetivo
Criar um ponto de lifecycle limpo, tipado e não-destrutivo que permite a hooks inspecionar e mascarar/podar o histórico `ModelMessage[]` antes do envio ao provedor, com histerese de KV-cache.

### Alterações
1. **Novo evento no contrato de hooks (`define-hook.ts`, `hook-contracts.ts`, `stable-agent-lifecycle.ts`):**
   - Adicionar evento `context_history_prune` ao catálogo `DOTAGENTS_HOOK_EVENTS` e `HookEventNameSchema`.
   - **Payload do evento:**
     - `estimatedTokens`, `contextWindow`, `utilizationRatio` (`estimatedTokens / contextWindow`), `stepNumber` (`0` na entrada do turno, `>= 1` em `prepareStep`), `isMidTurn`.
     - `items`: lista estruturada e leve dos blocos candidatos com índice estável (`messageIndex`, `partIndex`, `kind: 'reasoning' | 'tool-result' | 'tool-call-input'`, `toolCallId`, `toolName`, `charLength`, `estimatedTokens`, `ageTurns`, `isError`, `filePathHint`, `preview`).
     - `currentGoal`: texto do último prompt do usuário (para avaliação S1 de relevância).
     - `lastPrunedAtTokens`: estado de histerese da conversa.
   - **Retorno tipado do evento (`DotAgentsHookResult<'context_history_prune'>`):**
     - `operations`: array de operações puras sobre índices (`{ op: 'drop_reasoning', messageIndex, partIndex }`, `{ op: 'mask_tool_result', toolCallId, replacement }`, `{ op: 'compact_tool_input', toolCallId, replacementInput }`).
     - `metadata`: métricas da poda (`tokensSaved`, `maskedCount`, `droppedReasoningCount`, `strategy: 'deterministic' | 's1'`).
2. **Serviço de Projeção (`src/server/lilka/messages/domain/services/history-pruning-projection.service.ts`):**
   - Aplica as `operations` em uma cópia rasa dos `ModelMessage[]` preservando 100% os invariantes de protocolo:
     - Nunca cria `tool-call` sem `tool-result` correspondente (mascaramento sempre mantém o bloco `tool-result` com texto placeholder curto).
     - Nunca muta `MessageEntity` ou `streamParts` persistidos no SQLite.
     - Mantém cache de *watermark* em memória por `conversationId` (com TTL/limpeza automática) para garantir histerese estável entre turnos e preservar KV-cache.
3. **Integração nos 2 pontos de envio:**
   - **Entrada do turno (`AiAdapter`, `ai.adapter.ts` após `toModelMessages`):** roda `context_history_prune` antes de `buildStreamResult`.
   - **Entre steps do mesmo turno (`AiStreamMapper.buildStreamResult`, `ai-stream.mapper.ts` dentro de `prepareStep`):** roda `context_history_prune` quando `messages` acumular muitos `tool_result` dentro de um único turno longo, **antes** do gatilho de `MidGenerationCompactionService`.
   - Se `LILKA_INTERNAL=1`, o executor já faz bypass automático (sem recursão).

### Validação da Fase 3
- Testes de contrato garantindo protocolo válido (`tool-call`/`tool-result` sempre pareados), SQLite imutável, zero poda abaixo do *high watermark* (KV-cache preservado) e poda em lote ao cruzar o limiar.

---

## Fase 4 — Hooks System 1 no `lilka-hooks` (`tool_error_triage` e `context_history_pruner`)

### Objetivo
Implementar os dois hooks práticos no `lilka-hooks` usando `ctx.decisions` (System 1) e `ctx.supportModel`, ambos com fallback determinístico gracioso quando os slots não estiverem configurados.

### 4.1 Hook `tool_error_triage` (`event: 'tool_calling_error'`)
- **Responsabilidades:**
  1. **Detector de Loop Determinístico (memória em processo por `conversationId` + `toolName` + assinatura normalizada do erro):** se a mesma tool falhar com erro equivalente >= 3 vezes seguidas, classifica imediatamente como `loop_detected` e instrui o agente a mudar de estratégia em vez de repetir a chamada.
  2. **Classificação rápida System 1 (`ctx.decisions.choice`):** quando `ctx.decisions` está disponível e não houve curto-circuito de loop, classifica a falha em 5 categorias fechadas (`transient_retry`, `arg_fixable`, `missing_prerequisite`, `loop_detected`, `hard_blocker`).
  3. **Destilação seletiva de logs extensos (`ctx.supportModel`):** se `error.message` / `toolOutput` exceder 4 KB, usa `ctx.supportModel.generateText` (limite 180 tokens, timeout curto) para extrair causa raiz + linha/arquivo exatos, **anexando** sem remover `code`, `exitCode` nem as últimas linhas do erro original.
  4. **Entrega ao Agente (`fallbackOutput` preservando status de erro):** retorna objeto estruturado com `success: false`, o erro original preservado (ou destilado com evidência) e um campo `triage: { category, confidence, guidance, repeatCount }`.
- **Nota de runtime:** garantir em `ToolSetBuilderAdapter.finalizeLifecycleToolResult` e `DotAgentsTsHookExecutorService` que `tool_calling_error` receba `toolOutput` (quando falha estruturada) e que `fallbackOutput` preserve a marcação de erro no stream sem mascarar a falha como sucesso.

### 4.2 Hook `context_history_pruner` (`event: 'context_history_prune'`)
- **Política de Histerese (KV-Cache Safe):**
  - *High watermark:* `0.58` (58% da janela efetiva). Abaixo disso, retorna `undefined` (zero alteração no prefixo -> **100% cache hit**).
  - *Target low watermark:* `0.38` (38% da janela efetiva).
  - *Janela protegida:* últimos `2` turnos do usuário (ou últimos `4` steps no `prepareStep` mid-turn) nunca são tocados.
- **Estágio 1 — Poda Determinística (0 ms, custo $0):**
  1. Remove blocos `reasoning` / `thinking` antigos fora da janela protegida (`drop_reasoning`).
  2. Deduplica `tool_result` de leituras repetidas do mesmo arquivo (`read_file` / `view_file` / `file_read`), mantendo apenas a leitura mais recente e mascarando as anteriores (`[pruned: superseded read of <path>]`).
  3. Compacta `tool_input` muito grande (> 2 KB) de chamadas antigas que já falharam (`compact_tool_input`).
- **Estágio 2 — Observation Masking com System 1 (`ctx.decisions.askMany`):**
  - Se após o Estágio 1 os tokens estimados ainda estiverem acima do *target low watermark* (`0.38`), seleciona os `tool_result` antigos restantes (> 600 chars) e consulta `ctx.decisions.askMany` em paralelo (`keep` vs `mask`, considerando `currentGoal`, `toolName`, `isError`, `ageTurns` e `preview`).
  - Mascara primeiro os classificados como `mask` (do mais antigo ao mais novo) até atingir o *low watermark*, substituindo o corpo por `[pruned tool_result: <toolName> (<chars> chars) — call again if exact output is needed]`.
  - **Fallback sem System 1:** se `ctx.decisions` não estiver configurado, mascara os `tool_result` elegíveis mais antigos (exceto erros recentes) por ordem FIFO até atingir o *low watermark*.

### Registro no `lilka-hooks`
- Adicionar `helpers-pruning.data.ts` e os dois hooks (`tool_error_triage` e `context_history_pruner`) em `src/server/lilka/hooks/outbound/packs/lilka-hooks/{hooks.data.ts,index.ts}`, respeitando `LILKA_INTERNAL=1` e o formato nativo já usado pelo pack.

---

## Fase 5 — Verificação, Testes e Qualidade

1. **Testes Unitários & Integração:**
   - `Agent.capabilityModels` CRUD + `AGENT.md` round-trip (incluindo sync de `support_model` e rejeição de campos legados).
   - `DotAgentsRuntimeContextFactory`: precedência `Hook/Tool > Agent > Console` e semântica de `'disabled'` / `'inherit'` / `'default'`.
   - `ToolSetBuilderAdapter`: auto-exposição de `media-image`, `media-video`, `media-audio`, `ai` via Progressive Discovery; bloqueio por `curationAllowed`, `toolUseMode=DISABLED`, `deny` e guarda read-only.
   - `HistoryPruningProjectionService` + `context_history_pruner`: preservação de KV-cache abaixo do watermark, poda determinística (thinking + dedup de leitura), batch S1 (`ctx.decisions.askMany`), fallback determinístico sem S1, integridade de pares `tool-call`/`tool-result` e imutabilidade do SQLite.
   - `tool_error_triage`: classificação S1 (`ctx.decisions.choice`), detector de loop após 3 falhas idênticas, destilação de erro > 4 KB com `ctx.supportModel` preservando `exitCode`/erro real, e fallback sem S1/support.
2. **Gates Determinísticos:**
   - `rtk bun run generate` (sincronizar tipos tRPC cliente/servidor).
   - `rtk bun run typecheck` (0 erros).
   - `rtk bun test` nas suítes novas e de regressão (hooks, agents, tools, messages).
   - `rtk bunx biome check` nos arquivos alterados/criados.
