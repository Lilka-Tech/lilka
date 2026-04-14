# triggers

## Dependencies
- `tasks`

## Dependents
(nenhum direto)

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `trigger.entity.ts`

Services:
- `trigger.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `adapters/` (cron, watcher)

## Dependency Diagram

```mermaid
graph LR
  M["triggers"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
