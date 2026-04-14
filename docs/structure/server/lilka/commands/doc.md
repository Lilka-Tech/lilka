# commands

## Dependencies
(nenhuma)

## Dependents
- Frontend consome via tRPC

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `command.entity.ts`

Services:
- `command.service.ts`

### Inbound
- `dtos/`
- `routers/`
- `mappers/` (em domain)

### Outbound
(nenhum adapter)

## Dependency Diagram

```mermaid
graph LR
  M["commands"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
