# Triggers

## 1. Propósito

Agenda **disparos automáticos** — cron jobs e triggers de evento que criam tasks ou invocam agencies. Triggers com `historySettingId` são gerenciados por History e ocultos da página Triggers. A execução resultante entra no ciclo normal de Hooks + Actions com proveniência do trigger.

## 2. Entidades principais

**`TriggerEntity`** (`triggers/domain/entities/trigger.entity.ts`):

- `id`, `projectId`, `type`, `isActive`
- `agencyId` — agency a executar
- Cron: `cronExpression`, `timezone`
- `historySettingId` — ownership da automação de History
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
4. **Hooks** — a task disparada usa o ciclo normal do Agent, com a origem do trigger disponível como metadado seguro para condições de Hook.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Scheduler | registro de cron jobs |
| Tasks | criação e execução |
| Agencies | target do workflow |
| Hooks + Actions | extensão da execução disparada |
| Memories | history triggers |
| Bootstrap | `syncRuntime` na inicialização |

## 6. Arquivos-chave

- `src/server/lilka/triggers/triggers.module.ts`
- `src/server/lilka/triggers/inbound/routers/trigger.router.ts`
- `src/server/lilka/triggers/domain/entities/trigger.entity.ts`
- `src/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case.ts`
- `src/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter.ts`
