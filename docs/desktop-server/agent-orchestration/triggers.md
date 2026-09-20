# Triggers

## 1. Propósito

Agenda **disparos automáticos** — cron jobs e triggers de evento que criam tasks ou invocam agencies. Triggers com `behaviorKey` ou `historySettingId` são gerenciados pelo hub de Behaviors/History e ocultos da página Triggers.

## 2. Entidades principais

**`TriggerEntity`** (`triggers/domain/entities/trigger.entity.ts`):

- `id`, `projectId`, `type`, `isActive`
- `agencyId` — agency a executar
- Cron: `cronExpression`, `timezone`
- `behaviorKey`, `historySettingId` — ownership de sistema
- Variáveis de input para a task criada

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryTriggers` | Query | Lista triggers visíveis do projeto |
| `queryTriggerById` | Query | Detalhe |
| `validateCronExpression` | Query | Valida expressão cron (`node-cron`) |
| `createTrigger` | Mutation | Cria trigger |
| `updateTrigger` | Mutation | Atualiza |
| `deleteTrigger` | Mutation | Remove |

## 4. Fluxos de execução

1. **Registro** — `CreateTriggerUseCase` persiste; `TriggerRuntimeRegistrationAdapter` registra no scheduler (bootstrap `syncRuntime`).
2. **Tick cron** — `FireCronTriggerUseCase` cria task e chama `ExecuteTaskUseCase`.
3. **History triggers** — `HistoryTriggerService` sincroniza triggers de memória no bootstrap.
4. **Behaviors** — `SystemBehaviorService.updateTrigger` gerencia triggers de behaviors.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Scheduler | registro de cron jobs |
| Tasks | criação e execução |
| Agencies | target do workflow |
| System Behaviors | triggers owned |
| Memories | history triggers |
| Bootstrap | `syncRuntime` na inicialização |

## 6. Arquivos-chave

- `src/server/lilka/triggers/triggers.module.ts`
- `src/server/lilka/triggers/inbound/routers/trigger.router.ts`
- `src/server/lilka/triggers/domain/entities/trigger.entity.ts`
- `src/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case.ts`
- `src/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter.ts`
