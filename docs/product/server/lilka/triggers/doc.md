# triggers

## Purpose
Disparar execuções de tasks automaticamente a partir de cron ou watcher de arquivos.

## Responsibilities
- CRUD de triggers (cron, file-watcher)
- Registrar/cancelar watchers em runtime
- Criar tasks quando trigger dispara

## Domain Rules
- Trigger enabled=false pausa execuções sem deletar
- Cron expressions são validadas antes de registro

## User Stories
TBD: user stories ainda não formalizadas para este módulo.
