# users

## Dependencies
(nenhuma)

## Dependents
- `listings` (autoria)

## Contracts Exposed
- `MarketplaceContextData` (tipo — TBD: virar contract)

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `marketplace-user.entity.ts`

Services:
- `marketplace-user.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
(TBD: JwtPort/HashPort)

## Dependency Diagram

```mermaid
graph LR
  M["users"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
