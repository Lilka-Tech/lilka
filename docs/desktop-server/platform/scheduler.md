# Scheduler

## 1. Propósito

Registro interno de **cron jobs** — abstração sobre `node-cron` para triggers e behaviors. Não expõe tRPC público; outros módulos registram handlers via contracts.

## 2. Entidades principais

Jobs em memória gerenciados por **`CronJobManagerService`** — registry de id → schedule + handler.

## 3. Procedures tRPC

Nenhuma exposta diretamente. Use-cases internos:

- `RegisterCronJobUseCase`
- `UpdateCronJobUseCase`
- `UnregisterCronJobUseCase`

## 4. Fluxos de execução

1. Bootstrap `syncRuntime` registra triggers ativos.
2. Tick → `FireCronTriggerUseCase` ou handler de behavior.
3. `NodeCronScheduleAdapter` implementa `CronScheduleContract`.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Triggers | cron triggers |
| System Behaviors | behavior crons |
| Bootstrap | sync na inicialização |

## 6. Arquivos-chave

- `src/server/lilka/scheduler/scheduler.module.ts`
- `src/server/lilka/scheduler/domain/services/cron-job-manager.service.ts`
- `src/server/lilka/scheduler/outbound/adapters/node-cron-schedule.adapter.ts`
