# providers

## Dependencies
(nenhuma)

## Dependents
- `models`, `messages`

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `provider.entity.ts`

Services:
- `provider.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `seed/`

## Dependency Diagram

```mermaid
graph LR
  M["providers"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
