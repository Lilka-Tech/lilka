# Bootstrap

## 1. Propósito

Orquestra **inicialização serial** do desktop server na subida — migrations de ownership, seeds canônicos e registro de triggers/cron em runtime.

## 2. Entidades principais

Nenhuma — coordena seeds e services existentes.

## 3. Procedures tRPC

Nenhuma.

## 4. Fluxos de execução

`LilkaBootstrapOrchestrator.onApplicationBootstrap()` executa em ordem:

1. `HistoryTriggerSchemaMigrationSeed` (opcional) — migra schema de history triggers
2. `AssignOrphansToDefaultProjectSeed` — repara recursos órfãos
3. `SystemAgenciesSeed` — agencies de sistema
4. `HistoryTriggerService.sync()` — sincroniza triggers de memória
5. `TriggerRuntimeRegistrationAdapter.syncRuntime()` — registra crons no scheduler

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Projects | orphan assignment |
| Agencies | system seed |
| Memories | history triggers |
| Triggers | runtime registration |
| Scheduler | cron jobs |

## 6. Arquivos-chave

- `src/server/lilka/bootstrap/lilka-bootstrap.orchestrator.ts`
- `src/server/lilka/app.module.ts` — provider registration
