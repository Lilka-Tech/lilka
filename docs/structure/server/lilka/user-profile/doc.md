# user-profile

## Dependencies
(nenhuma)

## Dependents
- `packages` (author metadata)

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `user-profile.entity.ts`

Services:
- `user-profile.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
(nenhum)

## Dependency Diagram

```mermaid
graph LR
  M["user-profile"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
