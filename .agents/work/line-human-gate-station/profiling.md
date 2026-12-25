# Profiling — Human Gate Station nas Lines (`human_gate`)

## 1. Objetivo e Decisões Alinhadas

Adicionar um novo tipo de station nas Lines (`stepKind: 'human_gate'`) em que a execução pausa de forma durável aguardando um revisor humano. O revisor recebe todo o contexto da task, evidências de workspace/preCheck, comentários e o último `send_task`, e decide o próximo passo usando o **mesmo protocolo `send_task`** de qualquer station de agente.

Decisões fechadas com o usuário:
1. **Chamadores bloqueantes (`create_task({ wait: true })` / `wait_for_task`):** retornam imediatamente com `status: 'waiting_human'` + resumo do gate para o agente avisar o usuário sem travar o turno.
2. **Escopo v1:** execução local completa (Engine + UI do editor/execução + Inbox/Notificação + CLI + `.agents/lines/` portável), com **fail-closed** no Cloud Harness.
3. **Ergonomia do painel de revisão:** destino (stations permitidas em `allowedNextStepIds` + terminais válidos) e `instruction` em destaque, com campos avançados de `send_task` (`observations`, `artifacts`, `verification`, `walkthrough`, `label`) expansíveis e comentários integrados (`post_task_comment` / `list_task_comments`).
4. **Topologia e timeout:** permitido em stations raiz e dentro de Sub-lines, **proibido em branch paralela** (`parentId`), aceitando `preCheck` opcional e sem timeout automático (espera indefinida até decisão humana ou cancelamento).

---

## 2. Mapa Arquitetural da Codebase (Estado Atual)

### 2.1 Tipos de Station e Validação de Grafo
- [step-kind.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/step-kind.constants.ts):
  - `STEP_KINDS = ['normal', 'quality_gate', 'final', 'fail'] as const`.
  - Helpers: `isQualityGateStepKind`, `isFinalStepKind`, `isFailStepKind`, `isTerminalStepKind`, `stepKindOrderRank`.
- [step.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/steps/domain/entities/step.entity.ts):
  - `stepKind` usa `z.enum(STEP_KINDS)`, `agentId` já é nullable (`UUID | null`), `stationConfig` já suporta `preCheck`.
- [step-reference.validator.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/steps/domain/validators/step-reference.validator.ts):
  - Valida criação e atualização de stations; bloqueia edição de `final`/`fail` e rotas em branches paralelas (`parentId`).
  - Precisa proibir `stepKind === 'human_gate'` com `parentId`, `subAgencyId` ou `parallelAgentIds`/`parallelTasks`, e limpar/proibir `agentId` em `human_gate`.
- [agency-graph-topology.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/steps/domain/services/agency-graph-topology.service.ts) e [step-preparation.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/step-preparation.service.ts):
  - Hoje `isExecutable(step)` exige `agentId || subAgencyId || parallelChildren`. Uma station `human_gate` **não tem agente**, logo precisa ser considerada executável em ambos os serviços (`isHumanGateStepKind(step.stepKind)`).

### 2.2 Motor de Execução, Leases, Checkpoints e Worktree
- [task-status.enum.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/enums/workflows/task-status.enum.ts):
  - Hoje: `PENDING | RUNNING | COMPLETED | FAILED | CANCELLED`.
  - Precisa incluir `WAITING_HUMAN = 'waiting_human'`.
- [task.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/entities/task.entity.ts) e [initialize-lilka-data-source.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/bootstrap/initialize-lilka-data-source.ts):
  - `ensureAdditiveSqliteSchema` adiciona automaticamente colunas novas em SQLite existentes via `ALTER TABLE ... ADD COLUMN` sem recriar tabelas.
  - Podemos adicionar duas colunas nullable `simple-json` em `TaskEntity`: `pendingHumanGate` (snapshot do gate ativo para UI/CLI/agentes) e `pendingResumeRoute` (continuação validada pós-resolução para retomada segura em raiz ou Sub-line).
- [execute-task.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts):
  - Claim de lease (`claimPendingExecutionLease`), heartbeat periódico, preparo de worktree (`prepareWorktree`), execução (`runExecution`), finalização de worktree (`finalizeWorktreeExecution` no `finally`), atualização de métricas e `closeTaskExecution`.
  - **Ponto crítico #1 (Worktree):** no `finally`, hoje `finalizeWorktreeExecution` roda sempre que `worktreeInfo` existe. Quando pausar em `human_gate`, deve pular `finalizeWorktreeExecution` para manter o worktree intacto até a retomada.
  - **Ponto crítico #2 (Métricas acumuladas):** ao retomar após pausa, `tokensIn`, `tokensOut`, `costUsd` e `durationMs` devem ser somados aos valores já persistidos na task, em vez de sobrescrevê-los.
  - **Ponto crítico #3 (Trace):** não fechar a trace (`closeTaskExecution`) como terminal ao pausar; registrar evento `task.human_gate.paused` e retomar a mesma trace ao continuar.
- [task-step-traversal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-step-traversal.service.ts):
  - `executePlannedStep` despacha terminal → paralelo → sub-line → agente. Inserir ramo `isHumanGateStepKind(step.stepKind)` antes do agente.
  - Ao entrar em `human_gate`, executa `prepareStationEvidenceInput` (evidências git + `preCheck` opcional) **antes** de pausar, constrói `PendingHumanGateState` (incluindo `destinations` resolvidas, `receivedHandoff` estruturado e `suggestedWalkthrough` quando destino terminal for permitido), marca o step como `'waiting_human'` e propaga a pausa até `executeStepSequence` e `executeSubAgencyStep`.
  - **Sub-lines:** quando `executeSubAgencyStep` recebe `pausedAtHumanGate`, mantém o registro wrapper com `status: 'waiting_human'` (preservando `wrapperVisitId` e `wrapperAttempt`), sem completar nem falhar o wrapper. Na retomada, `executeSubAgencyStep` reaproveita `wrapperVisitId`/`wrapperAttempt` e consome `pendingResumeRoute` no nível correto de `invocationPath`.
- [task-execution-checkpoint.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-execution-checkpoint.service.ts):
  - `stripStaleRunningStepExecutions` remove apenas `status === 'running'`, preservando automaticamente registros `'waiting_human'` e `'completed'`.
  - `resolveExecutionCheckpoint` precisa suportar `pendingResumeRoute` como checkpoint prioritário na retomada.
- [task-execution-recovery.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-execution-recovery.service.ts):
  - `findStaleRunningExecutions` consulta exclusivamente `status = 'running'`. Tasks em `waiting_human` ficam imunes a falsos positivos de recovery e sobrevivem a reinícios.
- [cancel-task.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/cancel-task.use-case.ts) e [task-terminal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-terminal.service.ts):
  - Hoje permitem cancelar apenas `PENDING` e `RUNNING`. Devem incluir `WAITING_HUMAN`, limpando `pendingHumanGate` e `pendingResumeRoute` e convertendo registros `waiting_human` ao finalizar.
- [task-execution-subscribe-guard.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-execution-subscribe-guard.service.ts) e [query-task-execution-timeline.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/query-task-execution-timeline.use-case.ts):
  - Tratar `WAITING_HUMAN` como `isLive: true` / `continueLive: true` para o cliente continuar recebendo eventos assim que o humano resolver e a execução retomar.

### 2.3 Protocolo `send_task`, Contexto dos Agentes e Ferramentas DotAgents
- [send-task-route-validation.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/send-task-route-validation.ts):
  - `validateSendTaskRoute` valida destino por ID, nome ou alias terminal (`Completed`/`Finalizado`, `Failed`/`Falha`), autorização contra `allowedNextStepIds`, `label` obrigatório em terminais e `walkthrough` (>= 20 chars) ao concluir. Será reutilizada diretamente pelo `ResolveHumanGateUseCase`.
- [agency-orchestration-operational.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/agency-orchestration-operational.ts):
  - `formatTopologyNode`, `formatParticipantRow`, `formatDestinationSuffix` e `resolveStationKindLabel` devem sinalizar `(human gate)` / `[owner: Human Reviewer]` no `<line_context>`, orientando o agente anterior a preparar um handoff claro para revisão humana.
- [dotagents-step-tools.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-step-tools.data.ts), [dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts) e [dotagents-task-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-task-capability.service.ts):
  - `create_station`, `update_station` e `create_line_workflow` devem aceitar `stationKind: 'human_gate'` (sem exigir `agentId` / `agentName`).
  - `create_task({ wait: true })` (`executeBlockingLineTask`) e `wait_for_task` (`waitForTaskByEvents` / `waitForTaskByPolling`) devem encerrar a espera assim que `status === 'waiting_human'` ou evento `kind === 'task.waiting_human'`, retornando payload estruturado com `action: 'waiting_human'` e `humanGate`.

### 2.4 Cloud Harness (Fail-Closed) e Portabilidade `.agents/lines/`
- [harness-traversal.engine.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/apps/coding-agents/runner/harness/kernel/engine/harness-traversal.engine.ts):
  - Adicionar guarda explícita: se `isHumanGateStepKind(step.stepKind)`, lançar erro claro (`Human gate station "${step.name}" is not supported in cloud harness traversal yet.`).
- [dotagents-schemas.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/dotagents/dotagents-schemas.ts), [portable-resource.schemas.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/portable/portable-resource.schemas.ts) e [portable-configuration-import.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/harness/portable-resources/portable-configuration-import.service.ts):
  - `DotAgentsStepSchema.kind` já referencia `z.enum(STEP_KINDS)`; `PortableAgencyStepSchema.kind` aceita `z.string()`; `agentRef` já é nullable. Validar round-trip completo em `PortableConfigurationProjectionService` e `PortableConfigurationImportService` para `kind: 'human_gate'` com `agentRef: null` e `stationConfig.preCheck`.

### 2.5 Notificações, CLI e Frontend
- **Notificações:**
  - [notification-type.enum.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/enums/notifications/notification-type.enum.ts): adicionar `HUMAN_GATE_PENDING = 'human_gate_pending'`.
  - [notification-preferences.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/notifications/domain/entities/notification-preferences.entity.ts): reutilizar preferência `needsAttention` (ou adicionar coluna dedicada `humanGatePending` com default `true`). Usar `needsAttention` evita inflar a UI de preferências mantendo controle existente, ou podemos mapear `HUMAN_GATE_PENDING` para `needsAttention` no `CreateNotificationUseCase`.
  - [task-lifecycle-notifier.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/outbound/adapters/task-lifecycle-notifier.adapter.ts): adicionar `notifyAwaitingHuman(taskId, agencyId, gate)`.
  - [inbox/utils.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/inbox/utils.ts): mapear `human_gate_pending` com ícone dedicado (`UserCheck` / `Hand` / `TriangleAlert`) e chips (`agencyName`, `stationName`, `taskId`).
- **CLI:**
  - [src/cli/commands/manage/lines.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/manage/lines.ts): estender ações com `review` (inspeciona gate pendente, handoff recebido, destinos e comentários) e `send-task` / `resolve` (envia decisão `send_task` com `--target`, `--instruction`, `--observations`, `--artifacts`, `--verification`, `--walkthrough`, `--label`).
- **Frontend UI:**
  - **Editor de Line:** [LineStationsEditor.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/LineStationsEditor.tsx) e [EditorTab.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/EditorTab.tsx) — permitir selecionar o tipo de station (`normal`, `quality_gate`, `human_gate`), esconder seletor de agente em `human_gate`, exibir badge `Human Gate`, e suportar edição de `preCheck` (opcional). Atualizar também [AgencyKanbanMonitorPane.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.tsx), [InspectorPanel.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/components/InspectorPanel/InspectorPanel.tsx) e [TeamRosterList.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/components/TeamRosterList/TeamRosterList.tsx).
  - **Execução e Revisão:**
    - [StatusChip.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/StatusChip/StatusChip.tsx), [execution-helpers.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/execution-helpers.ts) e [RunColumn.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AgenciesView/RunColumn.tsx): adicionar `StatusKind = 'waiting_human'` (cor de atenção/âmbar, sem parecer `running` nem `error`).
    - [lineExecutionModel.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/utils/lineExecutionModel.ts), [LineProgressStrip.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/LineExecution/LineProgressStrip.tsx), [StationExecutionBlock.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/LineExecution/StationExecutionBlock.tsx), [LineExecutionView.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/LineExecution/LineExecutionView.tsx) e [TaskExecutionHistory.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx):
      - Novo componente `HumanGateReviewPanel` renderizado inline no `StationExecutionBlock` quando a station está em `waiting_human`:
        - Exibe contexto recebido: instrução do último `send_task`, `observations`, `artifacts`, `verification`, evidências de workspace/preCheck (colapsáveis) e feed de comentários da task (incluindo comentários de usuário + composer `postTaskComment` inline).
        - Controles em destaque: seletor de destino entre `pendingHumanGate.destinations` (marcando `→ avanço`, `↩ retorno`, `✓ concluir`, `✕ falha`) + textarea de `instruction` (obrigatória).
        - Seção expansível "Campos avançados do `send_task`": `observations`, `artifacts` (lista de paths/URLs), `verification`, `walkthrough` (pré-preenchido com `suggestedWalkthrough` quando destino for `Completed`) e `label` (auto-selecionado para terminais).
        - Botão de envio (`Enviar handoff`) chamando `trpc.taskRouter.resolveHumanGate.useMutation(...)`.
      - Nota importante em [TaskExecutionHistory.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx#L301-L303): hoje `loadedComments` filtra `comment.authorType === 'agent'`, ocultando comentários de usuários humanos (`authorType === 'user'`)! Para o `HumanGateReviewPanel` (e colaboração humano↔agente), devemos exibir comentários de `'agent'` e `'user'`.
  - **i18n:** atualizar [pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/i18n/pt.ts), [en.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/i18n/en.ts) e [es.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/i18n/es.ts) com paridade total.
