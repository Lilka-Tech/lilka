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
- Config/UI: campo nullable preservado em DTO/entity/copy/portable/snapshot e migração idempotente; seletor de três strategies, modo anterior permanece.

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
