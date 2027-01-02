# Plano de Implementação — Station `human_gate` nas Lines

## Objetivo

Adicionar `human_gate` como um tipo nativo de station nas Lines (`stepKind: 'human_gate'`). Ao atingir essa station, a execução executa eventuais evidências/preCheck, pausa de forma durável em SQLite (`status: 'waiting_human'`) liberando o lease sem destruir o worktree, notifica o usuário no Inbox e apresenta na UI e na CLI o contexto completo (último `send_task`, evidências, comentários) com o mesmo ferramental `send_task` de um agente para escolher qualquer destino permitido em `allowedNextStepIds` (avanço, retorno, ramificação ou encerramento em `Completed`/`Failed`).

---

## Fluxo de Estados e Retomada (Raiz e Sub-lines)

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> running: claimExecutionLease
    running --> waiting_human: entra em human_gate\n(persiste pendingHumanGate,\nsolta lease, preserva worktree)
    waiting_human --> pending: resolveHumanGate(send_task)\n(valida rota, grava handoff,\npersiste pendingResumeRoute)
    waiting_human --> cancelled: cancelTask
    running --> completed: terminal concluído
    running --> failed: terminal falha / erro
    running --> cancelled: cancelTask
```

```mermaid
sequenceDiagram
    participant Caller as Agent (create_task wait:true) / UI
    participant Exec as ExecuteTaskUseCase
    participant Trav as TaskStepTraversalService
    participant DB as SQLite (TaskEntity)
    participant Notif as Inbox / LiveEvents
    participant Human as Human Reviewer (UI / CLI)

    Caller->>Exec: execute(taskId)
    Exec->>Trav: executeStepSequence
    Trav->>Trav: Station anterior chama send_task -> HumanGate
    Trav->>Trav: prepareStationEvidenceInput (git diff + preCheck)
    Trav-->>Exec: pausedAtHumanGate (PendingHumanGateState)
    Exec->>DB: status=waiting_human, pendingHumanGate, release lease (mantém worktree)
    Exec->>Notif: publish task.waiting_human + Notification(human_gate_pending)
    Exec-->>Caller: retorna action='waiting_human' + resumo do gate (sem travar)

    Human->>DB: resolveHumanGate({ targetStepId, instruction, observations, artifacts, verification, walkthrough, label })
    Note over Human,DB: Valida com validateSendTaskRoute(), conclui step, persiste Message(send_task), grava pendingResumeRoute, status=pending
    DB->>Exec: re-dispara execute(taskId)
    Exec->>Trav: retoma via pendingResumeRoute (raiz ou Sub-line)
    Trav->>Exec: continua até terminal / próximo gate
```

---

## Fases de Execução

### Fase 1 — Contratos Compartilhados, Entidades, Validação e Portabilidade

**Objetivo:** introduzir `'human_gate'` em `STEP_KINDS`, `'waiting_human'` em `TaskStatus` e `StepExecutionRecord`, schemas de `PendingHumanGateState` / `PendingResumeRoute` e suporte completo no `.agents/lines/` portável.

#### Arquivos a alterar
- **[MODIFY]** [step-kind.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/step-kind.constants.ts)
  - Atualizar `STEP_KINDS = ['normal', 'quality_gate', 'human_gate', 'final', 'fail'] as const`.
  - Adicionar `isHumanGateStepKind(stepKind)`.
- **[MODIFY]** [task-status.enum.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/enums/workflows/task-status.enum.ts)
  - Adicionar `WAITING_HUMAN = 'waiting_human'`.
- **[MODIFY]** [task.types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/types/task.types.ts)
  - Estender `StepExecutionRecord['status']` com `'waiting_human'`.
  - Definir `PendingHumanGateDestination`, `PendingHumanGateHandoff`, `PendingHumanGateState` e `PendingResumeRoute`.
  - Incluir `pendingHumanGate?: PendingHumanGateState | null` e `pendingResumeRoute?: PendingResumeRoute | null` em `TaskUpdatePayload`.
- **[MODIFY]** [task.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/entities/task.entity.ts)
  - Adicionar colunas nullable `simple-json`: `pendingHumanGate` e `pendingResumeRoute` (adicionadas automaticamente em bancos existentes por `ensureAdditiveSqliteSchema`).
- **[MODIFY]** [step-reference.validator.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/steps/domain/validators/step-reference.validator.ts)
  - Em `validateCreate` e `validateUpdate`: se `effectiveStepKind === 'human_gate'`:
    - Proibir `parentId` (branch paralela não possui `send_task`), `subAgencyId`, `parallelAgentIds` e `parallelTasks`.
    - Proibir ou normalizar `agentId = null` (station humana não tem agente vinculado).
- **[MODIFY]** [agency-graph-topology.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/steps/domain/services/agency-graph-topology.service.ts) e [step-preparation.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/step-preparation.service.ts)
  - Atualizar `isExecutable` / `isExecutableStep` para retornar `true` quando `isHumanGateStepKind(step.stepKind)`.
- **[MODIFY]** [agency-orchestration-operational.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/agency-orchestration-operational.ts)
  - Exibir `(human gate)` em `formatTopologyNode`, `[owner: Human Reviewer]` em `formatParticipantRow` / `formatDestinationSuffix`, e `'human_gate'` em `resolveStationKindLabel`.
- **[MODIFY]** [portable-configuration-projection.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/harness/portable-resources/portable-configuration-projection.service.ts) e [portable-configuration-import.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/harness/portable-resources/portable-configuration-import.service.ts) (e verificar [project-snapshot.schema.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/schemas/project-snapshot.schema.ts))
  - Garantir round-trip fiel de `stepKind: 'human_gate'`, `agentRef: null` e `stationConfig` em `.agents/lines/<slug>/line.md`.

---

### Fase 2 — Engine de Pausa Durável, Retomada (Raiz & Sub-line) e Fail-Closed no Cloud

**Objetivo:** implementar a pausa limpa no `human_gate`, o use-case atômico `ResolveHumanGateUseCase`, a retomada exata tanto na Line raiz quanto dentro de Sub-lines, cancelamento a partir de `waiting_human` e proteção fail-closed no Cloud Harness.

#### Arquivos a criar / alterar
- **[MODIFY]** [use-cases/types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/types.ts)
  - Adicionar `pausedAtHumanGate?: PendingHumanGateState | null` a `StepRunResult`.
- **[MODIFY]** [step-state-manager.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/step-state-manager.service.ts)
  - Adicionar `markStepWaitingHuman(runtime, step, input, attempt, visitId)` e `markWrapperWaitingHuman(...)` (atualiza registro existente para `status: 'waiting_human'`).
  - Permitir que `completeStep` finalize tanto `'running'` quanto `'waiting_human'`.
- **[MODIFY]** [task-execution-checkpoint.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-execution-checkpoint.service.ts)
  - Estender `ExecutionCheckpoint` com metadados opcionais (`pendingFinalLabel`, `pendingTerminalWalkthrough`, `pendingHandoffArtifacts`, `resumeWrapperStepId`, `resumeWrapperVisitId`, `resumeWrapperAttempt`, `consumedPendingResumeRoute`).
  - Quando `pendingResumeRoute` estiver presente:
    - Na raiz (`invocationPath.length === 0`): apontar diretamente para `pendingResumeRoute.targetStepId` com `input`, `label`, `walkthrough`, `artifacts`.
    - Em Sub-line (`invocationPath.length > 0`): na raiz, apontar para `invocationPath[0].wrapperStepId` preservando `wrapperVisitId`/`wrapperAttempt`; dentro da sub-line correspondente (`agencyId === pendingResumeRoute.agencyId`), apontar para `pendingResumeRoute.targetStepId`.
- **[MODIFY]** [task-step-traversal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-step-traversal.service.ts)
  - Rastrear o último handoff estruturado (`lastIncomingHandoff`) ao transitar entre stations para popular `PendingHumanGateState.receivedHandoff` sem perder `observations`, `artifacts`, `verification` nem o nome da station de origem.
  - Em `executePlannedStep`: quando `isHumanGateStepKind(step.stepKind)`, chamar `executeHumanGateStep`:
    1. Executar `prepareStationEvidenceInput` (git diff + `preCheck` opcional).
    2. Montar lista `destinations` com base em `allowedNextStepIds` + terminais válidos conforme `completionMode`, marcando `isReturn` (via `stepDistances`) e `isTerminal`.
    3. Sintetizar `suggestedWalkthrough` (reutilizando `synthesizeTerminalWalkthrough`) se o destino `finalStepId` for permitido.
    4. Persistir o step em `status: 'waiting_human'` via `StepStateManager` e retornar `{ output: '', attempt, stepVisitId: visitId, pausedAtHumanGate }`.
  - Em `executeStepSequence`: propagar `pausedAtHumanGate` imediatamente; aceitar opções de retomada (`initialPendingFinalLabel`, `initialPendingTerminalWalkthrough`, `initialPendingHandoffArtifacts`, `pendingResumeRoute`) e limpar `pendingResumeRoute` no banco após iniciar a primeira station retomada.
  - Em `executeSubAgencyStep`: se `pendingResumeRoute` referenciar este wrapper (`invocationPath[0].wrapperStepId === step.id`), reutilizar `wrapperVisitId` e `wrapperAttempt` existentes (sem incrementar `attempt` nem duplicar bloco na timeline); se a sub-line retornar `pausedAtHumanGate`, marcar wrapper como `'waiting_human'` e propagar para cima sem completar nem falhar.
- **[MODIFY]** [execute-task.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts)
  - Quando `runExecution` retornar `pausedAtHumanGate`:
    - **Não executar** `finalizeWorktreeExecution` no `finally` (manter worktree vivo).
    - **Não fechar** a execution trace como terminal; registrar evento `task.human_gate.paused`.
    - Acumular `usage` parcial (`tokensIn`, `tokensOut`, `costUsd`, `durationMs`) sobre os valores já salvos da task.
    - Persistir `status: TaskStatus.WAITING_HUMAN`, `stepId: gate.stepId`, `pendingHumanGate: gate`, `pendingResumeRoute: null`, `executionRunnerId: null`, `executionHeartbeatAt: null`.
    - Publicar `liveEvents.publishTask(refreshed)` e evento `kind: 'task.waiting_human', type: 'human-gate-waiting'`.
    - Chamar `taskLifecycleNotifier.notifyAwaitingHuman(task.id, task.agencyId ?? null, gate)`.
  - Ao finalizar normalmente (ou em erro) após retomada: somar `usage` e `durationMs` aos valores acumulados anteriormente na task.
- **[NEW]** `src/server/lilka/tasks/domain/use-cases/resolve-human-gate.use-case.ts`
  - Input: `{ taskId, targetStepId, instruction, observations?, artifacts?, verification?, walkthrough?, label?, reviewerName? }`.
  - Passos dentro de `runSerializedManagerTransaction` (ou lock de escrita SQLite):
    1. Verificar `task.status === TaskStatus.WAITING_HUMAN` e `task.pendingHumanGate`.
    2. Validar rota usando **`validateSendTaskRoute()`** com `pendingHumanGate.completionMode`, `allowedNextStepIds`, `finalStepId`, `failStepId` e catálogo de `destinations`.
    3. Se destino for `finalStepId` com `concluído` e `walkthrough` não tiver sido preenchido explicitamente, usar `pendingHumanGate.suggestedWalkthrough` (ou `instruction` se >= 20 chars) antes de validar.
    4. Atualizar o `StepExecutionRecord` do `human_gate` (`status: 'completed'`, `completedAt`, `output`, `observations`, `artifacts`, `verification`, `walkthrough`, `validation`), adicionar `gate.stepId` a `completedStepIds`.
    5. Persistir `MessageEntity` canônica com `role: MessageRole.ASSISTANT` (ou `USER` — verificar compatibilidade com `extractSendTaskHandoffs` e `StationExecutionBlock`: `streamParts` com `{ type: 'tool-call', toolName: 'send_task', ... }` + `{ type: 'tool-result', toolName: 'send_task', output: { success: true } }`), garantindo renderização nativa do `StationHandoffCard` em raiz e Sub-lines.
    6. Construir `PendingResumeRoute` (com `input` formatado via `formatPreviousStationHandoff` para destinos não-terminais ou `instruction` para terminais).
    7. Atualizar condicionalmente `WHERE id = :id AND status = 'waiting_human'` para `status: TaskStatus.PENDING`, `stepId: resolvedStepId`, `pendingHumanGate: null`, `pendingResumeRoute`, `stepExecutions`, `completedStepIds` — lançando `ConflictException('HUMAN_GATE_ALREADY_RESOLVED')` se `affected === 0`.
  - Fora da transação: registrar trace `task.human_gate.resolved`, publicar `step.completed` + `task.updated`, e disparar `executeTaskUseCase.execute(task.id)` de forma assíncrona.
- **[MODIFY]** [cancel-task.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/cancel-task.use-case.ts), [task-terminal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-terminal.service.ts), [task-execution-subscribe-guard.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-execution-subscribe-guard.service.ts), [query-task-execution-timeline.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/query-task-execution-timeline.use-case.ts), [task-execution-event-mapper.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-execution-event-mapper.service.ts) e [task-progress-publisher.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-progress-publisher.service.ts)
  - Permitir cancelamento de tasks em `WAITING_HUMAN` (limpando `pendingHumanGate` e `pendingResumeRoute`).
  - Em `QueryTaskExecutionTimelineUseCase` e `TaskExecutionSubscribeGuardService`, tratar `WAITING_HUMAN` como `isLive: true` / `continueLive: true` e emitir evento `step.waiting_human` na reconstrução da timeline.
- **[MODIFY]** [harness-traversal.engine.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/apps/coding-agents/runner/harness/kernel/engine/harness-traversal.engine.ts)
  - Fail-closed explícito ao encontrar `isHumanGateStepKind(step.stepKind)`.

---

### Fase 3 — tRPC API, Notificações no Inbox, Ferramentas DotAgents e CLI

**Objetivo:** expor `resolveHumanGate` via tRPC, criar notificações no Inbox, atualizar ferramentas DotAgents (`create_station`, `update_station`, `create_line_workflow`, `create_task`, `wait_for_task`) e adicionar comandos na CLI.

#### Arquivos a alterar
- **[MODIFY]** [task.dto.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/inbound/dtos/task.dto.ts), [task-response.mapper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/inbound/mappers/task-response.mapper.ts), [task.router.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/inbound/routers/task.router.ts) e [tasks.module.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/tasks.module.ts)
  - Expor `pendingHumanGate` em `TaskResponseSchema` e `toTaskResponse`.
  - Adicionar `MutationResolveHumanGateInput` e mutation `taskRouter.resolveHumanGate`.
  - Registrar `ResolveHumanGateUseCase` em `TasksModule`.
- **[MODIFY]** [notification-type.enum.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/enums/notifications/notification-type.enum.ts), [task-lifecycle-notifier.contract.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/contracts/task-lifecycle-notifier.contract.ts), [task-lifecycle-notifier.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/outbound/adapters/task-lifecycle-notifier.adapter.ts), e [create-notification.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/notifications/domain/use-cases/create-notification.use-case.ts)
  - Adicionar `NotificationType.HUMAN_GATE_PENDING = 'human_gate_pending'` (respeitando preferência `needsAttention`).
  - `notifyAwaitingHuman(taskId, agencyId, gate)` cria notificação com título `"{lineName}: aguardando revisão em {stepName}"`, descrição com preview da `instruction` recebida e metadata `{ taskId, agencyId, agencyName, projectId, stepId, stepName }`.
- **[MODIFY]** [dotagents-step-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-step-tools.data.ts), [dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts) e [dotagents-task-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-task-capability.service.ts)
  - Aceitar `stationKind: 'human_gate'` em `create_station`, `update_station` e `create_line_workflow` (sem exigir `agentName`/`agentId`).
  - Em `dotagents-task-capability.service.ts`:
    - `create_task({ wait: true })` e `wait_for_task` retornam imediatamente quando `status === 'waiting_human'` ou evento `kind === 'task.waiting_human'`, com `{ success: true, entity: 'task', action: 'waiting_human', waitingForHuman: true, humanGate, ... }`.
    - `get_task` (`richTaskDetail`) inclui `pendingHumanGate` quando presente.
- **[MODIFY]** [src/cli/commands/manage/lines.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/manage/lines.ts)
  - Adicionar `lilka lines review <taskId>` (mostra status do gate, handoff recebido, evidências, comentários e tabela de destinos permitidos).
  - Adicionar `lilka lines send-task <taskId> --target <id|name> --instruction <text> [--observations ...] [--artifacts a,b] [--verification ...] [--walkthrough ...] [--label ...]` (chama `ResolveHumanGateUseCase`).

---

### Fase 4 — Frontend UI (Editor de Line, Painel de Revisão Humana, Inbox e i18n)

**Objetivo:** permitir criar/editar stations `human_gate` na Line, exibir o estado `waiting_human` em toda a interface, oferecer um painel de revisão ergonômico com paridade total de `send_task` + comentários, e integrar o clique da notificação no Inbox.

#### Arquivos a criar / alterar
- **[MODIFY]** [StatusChip.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/StatusChip/StatusChip.tsx), [execution-helpers.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/execution-helpers.ts) e [RunColumn.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/RunColumn.tsx)
  - Adicionar `'waiting_human'` a `StatusKind`, `TaskStatus`, `StepExecutionStatus`, `mapTaskStatus` e `mapStepExecutionStatus` com tom de atenção distinto (`warn`/`attention`).
- **[MODIFY]** [LineStationsEditor.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/LineStationsEditor.tsx), [EditorTab.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/EditorTab.tsx), [AgencyKanbanMonitorPane.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.tsx), [InspectorPanel.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/components/InspectorPanel/InspectorPanel.tsx) e [TeamRosterList.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/components/TeamRosterList/TeamRosterList.tsx)
  - Adicionar seletor de tipo de station (`normal`, `quality_gate`, `human_gate`) no card do `LineStationsEditor` (e botão/ação rápida para adicionar `Human Gate` se útil).
  - Quando `stepKind === 'human_gate'`: ocultar seletor de agente (enviando `agentId: null`), exibir badge `Human Gate`, manter campo de objetivo/instruções ao revisor, rotas permitidas e `maxRetries`.
- **[NEW]** `src/client/lilka/features/task-workflow/components/LineExecution/HumanGateReviewPanel.tsx` (+ CSS module)
  - Renderizado no `StationExecutionBlock` ativo quando `task.status === 'waiting_human'` e `task.pendingHumanGate?.stepId === visit.stepId`.
  - Estrutura visual (progressive disclosure):
    1. **Cabeçalho de contexto:** badge "Aguardando revisão humana", descrição da station, origem do último `send_task`.
    2. **Contexto recebido:** instrução do handoff, `observations`, `artifacts` (chips), `verification`, e bloco expansível com evidências de workspace/`preCheck` (`rawInput`).
    3. **Comentários da task:** lista de comentários (`agent` + `user`) + input rápido para postar comentário sem ainda rotear (`trpc.taskRouter.postTaskComment`).
    4. **Decisão (`send_task`):**
       - Seletor de destino (`pendingHumanGate.destinations` — botões/chips com direção `→`, `↩`, `✓`, `✕`).
       - Campo obrigatório `instruction` (orientação ao próximo agente ou resumo final).
       - Accordion expansível "Campos avançados do `send_task`": `observations`, `artifacts` (uma entrada por linha ou chips), `verification`, `walkthrough` (pré-preenchido com `suggestedWalkthrough` quando destino for terminal de conclusão) e `label` (auto-selecionado para terminais).
       - Ação primária "Enviar handoff" (`trpc.taskRouter.resolveHumanGate`) + tratamento de erro/conflito e estado `isPending`.
- **[MODIFY]** [lineExecutionModel.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/utils/lineExecutionModel.ts), [LineProgressStrip.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/LineExecution/LineProgressStrip.tsx), [StationExecutionBlock.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/LineExecution/StationExecutionBlock.tsx), [LineExecutionView.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/LineExecution/LineExecutionView.tsx) e [TaskExecutionHistory.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx)
  - Incluir `stepKind` no `StationVisitModel` e abrir automaticamente o bloco da station em `waiting_human`.
  - Incluir comentários `authorType === 'user'` em `TaskExecutionHistory.loadedComments` para que anotações humanas apareçam junto com as dos agentes.
  - Conectar `HumanGateReviewPanel` dentro do `LineExecutionView` → `StationExecutionBlock`, invalidando queries da task e comentários ao resolver.
- **[MODIFY]** [inbox/utils.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/inbox/utils.ts) e [NotificationsTitlebarPopover.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/inbox/NotificationsTitlebarPopover.tsx)
  - Registrar metadados de `human_gate_pending`, exibir chip com nome da station e garantir navegação para a task ao clicar na notificação.
- **[MODIFY]** [pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/i18n/pt.ts), [en.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/i18n/en.ts) e [es.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/i18n/es.ts)
  - Adicionar todas as chaves novas com paridade entre os 3 idiomas.

---

## Plano de Verificação

### 1. Testes Unitários e de Integração (Backend)
- **Step & Topology:**
  - Criação/atualização de `human_gate` sem `agentId`, bloqueio em branch paralela (`parentId`) e com `subAgencyId`/`parallelTasks`, validação de grafo com `human_gate` como entry ou intermediária.
- **Engine & Pausa/Retomada (Integration):**
  - Fluxo `AgentA -> HumanGate -> AgentB -> Completed`: pausa em `waiting_human`, worktree preservado, lease liberado, `TaskExecutionRecoveryService` não interfere; resolução via `ResolveHumanGateUseCase` encaminhando para `AgentB` com `instruction`/`observations`/`artifacts`/`verification` e retomada até `completed`.
  - Fluxo de retorno (loop): `Executor -> HumanGate -> Executor (rework) -> HumanGate -> Completed`, validando `suggestedWalkthrough` e métricas acumuladas.
  - Fluxo em Sub-line: `ParentStart -> SubLine(InnerA -> InnerHumanGate -> InnerB) -> ParentEnd`, garantindo retomada sem duplicar wrapper visit e propagação correta de retorno à Line pai.
  - Concorrência e cancelamento: dupla submissão simultânea em `resolveHumanGate` (segunda recebe conflito), cancelamento de task em `waiting_human`, rejeição de destino não autorizado por `validateSendTaskRoute`.
- **DotAgents Tools & Cloud Fail-Closed:**
  - `create_line_workflow` / `create_station` com `stationKind: 'human_gate'`.
  - `create_task({ wait: true })` e `wait_for_task` retornando imediatamente com `action: 'waiting_human'` e payload `humanGate`.
  - `harness-traversal.engine.ts` falhando explicitamente (fail-closed) em `human_gate`.
- **Portabilidade `.agents/lines/`:**
  - Round-trip projection → import preservando `kind: 'human_gate'`, `agentRef: null`, rotas e `preCheck`.

### 2. Testes de Frontend & CLI
- **Frontend (DOM / Integration):**
  - `LineStationsEditor`: criação/edição de station `human_gate` sem agente e conexão de rotas.
  - `HumanGateReviewPanel` + `LineExecutionView`: renderização do contexto recebido, toggle de campos avançados do `send_task`, postagem de comentário e submissão chamando `resolveHumanGate`.
  - `lineExecutionModel` + `StatusChip` + `inbox/utils`: renderização de `waiting_human` e `human_gate_pending`.
- **CLI:**
  - `lilka lines review <taskId>` e `lilka lines send-task <taskId> ...` (incluindo `--json`).

### 3. Comandos de Validação
- `rtk npm run typecheck` (ou script equivalente do `package.json`)
- Suítes direcionadas de unit/integration em `test/unit/...` e `test/integration/...` cobrindo tasks, steps, tools, harness portável, CLI e client (`lines-and-tasks-workflow.integration.test.tsx`, `lineExecutionModel.test.ts`).
- `rtk npm run build` (server + client) para garantir build limpo e sem quebras de contrato tRPC/i18n.

### 4. Verificação Manual Recomendada
1. Abrir uma Line no console, adicionar uma station `Human Gate` entre `Executor` e `Completed` (com rota de retorno para `Executor`), e disparar uma task.
2. Confirmar que a task pausa em `waiting_human`, gera notificação no Inbox e mostra o painel de revisão com o último `send_task` e comentários.
3. Testar um retorno para `Executor` com orientação; depois aprovar rumo a `Completed` (com `walkthrough` pré-sugerido) e validar a timeline completa com `StationHandoffCard` humano.
4. Testar disparar a mesma Line pelo chat (`lilkagent`) e confirmar que `create_task` retorna imediatamente avisando que a task aguarda revisão humana.
