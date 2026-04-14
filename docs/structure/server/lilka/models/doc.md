# models

## Dependencies
- `providers`

## Dependents
- `user-settings` (preferências)
- `messages`

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `model.entity.ts`

Services:
- `model.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `seed/`

## Dependency Diagram

```mermaid
graph LR
  M["models"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
