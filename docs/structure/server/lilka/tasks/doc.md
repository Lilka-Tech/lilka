# tasks

## Dependencies
- `agents`, `messages`, `steps`

## Dependents
- `triggers`, frontend (cowork/chat)

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `task.entity.ts`

Services:
- `task-execution.service.ts`
- `task-dependency.service.ts`
- `task-stream.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `adapters/` (task adapter)

## Dependency Diagram

```mermaid
graph LR
  M["tasks"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
