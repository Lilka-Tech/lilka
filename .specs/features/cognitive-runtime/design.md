# Cognitive Runtime pivot design

**Status:** Decided, autorizado pela solicitação de implementação. Spec: `spec.md`.

## Architecture Overview

Um Agent, uma configuração opcional `executionStrategy`, um loop de tools no AI SDK. A estratégia controla a produção da próxima etapa: S2 Only usa o modelo normal; S2 First mantém o coordinator como coprocessador; S1 First usa uma ponte de execução que consulta o coordinator, emite tool calls fechadas pelo protocolo normal ou delega ao modelo configurado. Essa ponte não executa tools nem replica o agent loop. Após resposta textual final, consulta S1 antes de encerrar. Fallback sem progresso preserva a resposta final.

## Code Reuse Analysis

Reusar `DecisionModelContract`, registry, candidate builder, validator/materialization, `CognitiveRuntimeTurnCoordinator`, `AiStreamMapper`, ToolSet e executor. O SDK valida os argumentos e executa as mesmas tools, inclusive permissions, hooks e journal. Compaction e successful send_task continuam controlando parada. Jev só continua no adapter/registry existentes.

## Components

- `ExecutionStrategy` enum e resolver puro: absent => legacy; S1 First só toma controle em authority com backend; ACP/Copilot usam effective S2 First explicitamente.
- Orchestrator: timeout imposto pelo runtime, resultado válido e canonizado, refresh opcional de snapshot antes de materializar, retries limitados, capability fan-out/sequencial.
- Coordinator: estado completo por etapa, tool routing e args fechados; exposição de routingAction e planos genéricos previamente descartados.
- Ponte de execução no adapter de messages: usa prompt atualizado/params.tools como estado, ações sintéticas passam pelo SDK, `onProviderRequest` só em chamada real. Normalizar modelos via mecanismo SDK suportado ou suportar V2/V3 sem cast semântico.
- Delegação em S1 First: handlers existentes de subagent/advisor são conectados como `execute` no ToolSet; resultados preliminares mantêm eventos e o resultado final volta ao histórico SDK. Nos outros modos a interceptação anterior permanece.
- Config/UI: campo nullable preservado em DTO/entity/copy/portable/snapshot e migração idempotente; seletor de quatro strategies, modo anterior permanece.

## Alternatives rejected

- Reescrever streamText como loop próprio: duplica executor e arrisca hooks, handoff, compaction.
- Só forçar toolChoice no início: mantém S2 no controle e não entrega S1 First.

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Coordinator só antes do stream | ai.adapter.ts:295 | S1 não controla etapas | Ponte por etapa no mesmo loop |
| `valid=false` ignorado | decision-orchestrator.service.ts:177 | Escolha inválida materializa | Teste e fallback explícito |
| Snapshot estático | decision-orchestrator.service.ts | Decisão stale executa | Refresh e hash completo antes de aplicar |
| Plano backend pode discordar de seleção | decision-validation.service.ts | Capability inventada | Validar/canonizar pelo espaço |
| Args numéricos/boolean stringificados | argument-classification.service.ts | Input inválido | Preservar valores JSON enumerados |
| Loops remotos | ACP/Copilot adapters | Controle por etapa indisponível | Effective strategy e motivo explícitos |
| Checkout já alterado | Git status baseline | Commit incluir terceiros | Stage somente arquivos próprios, preservar worktree |

## Validation

Bun bounded com fakes, SDK real com modelo fake, testes de schema/migration/portable/UI. Sem benchmark. Typecheck global, formatter/lint focado e lint global reportado. Verifier independente com mutantes em scratch.

## Bounded continuation

Quando S2 termina um plano e S1 escolhe uma tool que requer conteúdo aberto, a ponte permite uma continuação generativa na mesma etapa; o SDK continua sendo o único executor. Se o provider insiste em prosa em vez da tool solicitada, preserva o texto e conclui após duas chamadas generativas na etapa. Não há repetição ilimitada sem progresso.

## System 1 Only

A revisão confirma que o Candidate Builder já usa schemas/capabilities do runtime, o objetivo vem do prompt e os resultados vêm do histórico do SDK. Não é necessário pedir ao System 2 que construa esses fatos. A quarta strategy usa a mesma ponte e o mesmo executor, mas a ponte recebe uma política sem geração e pode operar sem uma instância de modelo generativo. Ela emite somente calls validadas, conclusão permitida ou erro explícito de unsupported.

O resolver preserva `system_1_only` mesmo quando sua configuração está incompleta; a validação de execução recusa backend/authority ausentes. O action space carrega `allowSystem2: false`; o Candidate Builder substitui escaladas por `UNSUPPORTED`. O coordinator preserva esse resultado e a ponte impede que erros, baixa confiança, stale, argumentos abertos ou ausência de handler cheguem ao provider. O SDK continua responsável por schema, approvals, execução e limite de etapas.

Uma restrição local à execução, herdada por operações assíncronas internas e isolada entre conversas, protege providers e transportes generativos. Preparação de contexto usa caminho determinístico; status/resumos gerados e hooks/despachos que iniciam outros agentes não são executados nesse modo. Guards de transporte também protegem chamadores diretos. Chamadas MCP/custom/processos e filas sem propagação segura ficam fora dos candidatos, com limite explícito; seus schemas sozinhos não provam ausência de geração. Isso evita duplicar um segundo tool loop ou acoplar a decisão ao Jev.

Memory/knowledge continuam usando retrieval e seleção existentes. Ações fechadas executáveis são materializadas pelo mesmo ToolSet. Os planos atuais de subagent/advisor/workflow que dependem de conteúdo ou executor generativo encerram como unsupported; não viram instruções para um modelo. Novos provedores de candidatos de domínio podem ampliar esse espaço posteriormente sem mudar a strategy.


Na preparação de knowledge, o modo fechado executa somente o domínio `knowledge_gate` habilitado; rejeição ou seleção ausente não pode ampliar o contexto para todos os chunks. Desabilitar explicitamente esse domínio preserva o retrieval determinístico autorizado. Um plano de memory/subagent/workflow sem handler fechado não pode ser descartado silenciosamente quando outra tool for selecionada: a etapa encerra unsupported antes de executar ou concluir. Erros de preparação atravessam o mesmo caminho de persistência de falhas.

## Configurable Cognitive Policy evolution (active design)

Status: decided by implementation mandate, 2026-09-19. Historical design above remains compatibility background.

### Architecture decision

Extend the existing cognitive-runtime with a versioned CognitivePolicy, an engine catalog over existing decision/model/ACP repositories, and a route resolver. Keep DecisionModelContract for closed selections and AiPort/AiContract for generation. The shared coordinator routes each decision domain, validates through the existing candidate/decision services, and emits durable operation events. Message execution consumes the same policy for loop control and open operations. Context adapters apply memory/Knowledge choices before insertion. There is one tool executor and one memory persistence lifecycle.

Alternatives rejected: a new all-purpose provider store duplicates secrets/model configuration; a second independent agent loop duplicates permissions/cancellation/history; adding more ExecutionStrategy enum combinations cannot represent per-operation composition.

### Policy contract

`cognitivePolicy: { version: 1, preset?: ExecutionStrategy, controller: 'generative' | 'closed', routes: Partial<Record<CognitiveOperation, CognitiveRoute>>, deniedEngines: EngineRef[], memory: {...}, knowledge: {...}, children: {...} }` is nullable on Agent. The preset is descriptive provenance only. Routes contain ordered `engines` references (`kind: decision | model | acp`, existing UUID `id`), `fallbackOn` triggers, `onUnsupported: error | skip`, `timeoutMs`, `maxRetries` and optional `minConfidence`. Missing routes are disabled; generation cannot be inferred from an unrelated model field for explicit policies. Legacy resolution returns a policy with `source: legacy` and an explanation of effective defaults without changing stored rows.

Operations: loop, reasoning, generation, coding, tool_selection, tool_arguments, memory_selection, memory_write, knowledge_selection, context_selection, subagent_selection, workflow_transition. Required capabilities derive from the operation. Descriptor capabilities include selection, ranking, generation, reasoning, coding, vision, structured_output, confidence, speculative_fan_out, tool_calling, external_loop. Capability claims reflect concrete adapter support; no vendor-name tests in domain logic. A model may implement both closed selection through validated structured output and open generation. ACP descriptors disclose their external-loop boundary.

Memory policy exposes retrieval enabled, scopes, selection fallback, write mode and existing budgets. Knowledge exposes retrieval enabled and selection fallback (`retrieval_order`, `skip`, `error`). Runtime ranking is an explicit deterministic option, not a fake engine. Named children use their own saved configuration; dynamic child inheritance is explicitly snapshotted and observable. Denied engines are checked at invocation, not only in UI.

### Integration and compatibility

Nullable simple-json column and idempotent seed; Agent DTO, clone/copy, snapshots, portable schema/projection/import/reconciliation and reference guards all preserve policy. Engine references reuse provider/model configuration and retain distinct model identity. Legacy fields remain untouched and valid; null clears the policy to legacy behavior. API returns effective policy/catalog diagnostics for inspection. UI provides preset selection and progressive per-operation editing. Existing journal/debugger feeds display cognitive events with user-readable explanations.

### Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| Memory routing currently only prose after injection | messages/outbound/adapters/ai.adapter.ts | Policy would appear effective but context already leaked | Filter in context preparation before model input |
| Knowledge best-effort gate retains all on failure | messages/outbound/adapters/knowledge-context.adapter.ts | Hidden context pollution | Explicit fallback choice and outcome event |
| Private ACP loop | acp-stream.adapter.ts | Cannot truthfully promise local step authority | Capability validation for explicit policy; preserve legacy behavior |
| Raw advisor stream bypasses cognitive coordinator | advisor-executor.adapter.ts | Child engine differs from declared policy | Route through child execution boundary |
| Portable backend-kind refs collapse identity | harness portable projection | Multiple decision engines collapse on round-trip | Preserve stable distinct refs |
| Shared checkout has concurrent S1 Only edits | baseline patch in /tmp | Lost changes or commits of unfinished work | Independent new-file foundation first; integrate after reconciliation |

### Validation approach

Start with schema/resolver unit tests and live baseline failures. Test actual SQLite migrations, API and portable round-trip. Extend real HTTP/SSE harness for deterministic failure/stale/cancel/permissions. Separately run an authenticated ACP/local engine with isolated memory and Knowledge fixtures. Browser validates preset/custom saves and operation events. Full relevant gates and independent adversarial verifier close the feature; unavailable engines remain unverified, never a fabricated PASS.

Policy foundation bounds: route deadline integer 100..300000 ms (default30000), retries0..5 (default0), optional confidence0..1, memory maxResults0..100 (default6). Duplicate route/deny refs and fallback triggers reject. Scope values reuse user/project storage enum. Preset decision routes retain existing 2000ms, confidence0.7 and one stale retry unless legacy tuning overrides; generation routes expose 120000ms default.
