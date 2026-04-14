# user-settings

## Dependencies
- `models`

## Dependents
- Frontend (management)

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `user-settings.entity.ts`
- `model-preference.entity.ts`

Services:
- `user-settings.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `seed/`

## Dependency Diagram

```mermaid
graph LR
  M["user-settings"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
