# listings

## Dependencies
- `users` (contexto autenticado — hoje via import direto, TBD: contract)

## Dependents
(nenhum interno)

## Contracts Exposed
TBD

## Contracts Consumed
TBD: `MarketplaceContextProviderContract`

## Layers

### Domain
Entities:
- `listing.entity.ts`

Services:
- `listing.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `repositories/` (TypeORM)
- `formatters/` (via inbound — TBD)

## Dependency Diagram

```mermaid
graph LR
  M["listings"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
