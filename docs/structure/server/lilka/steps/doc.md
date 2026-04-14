# steps

## Dependencies
- `tasks`

## Dependents
- Frontend (timeline)

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `step.entity.ts`

Services:
- `step.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
(nenhum adapter)

## Dependency Diagram

```mermaid
graph LR
  M["steps"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
