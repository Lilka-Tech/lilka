# marketplace-proxy

## Dependencies
- `packages` (for local `PackageImportService`)
- `shared/ports/http.port` (via `HttpModule`)
- `shared/infrastructure/env` (for `MARKETPLACE_API_URL`)

## Dependents
- Client feature `management/MarketplaceDashboard` (via lilka tRPC AppRouter).

## Contracts Exposed
- `MarketplaceContract` (abstract class)

## Contracts Consumed
- `PackageImportService` (from `packages` module)

## Layers

### Domain
Contracts:
- `contracts/marketplace.contract.ts`

Types:
- `types/marketplace.types.ts` (zod schemas + inferred types)

### Inbound
- `routers/marketplace.router.ts` — `@Router({ alias: 'marketplaceRouter' })`
- `response-dtos/marketplace.response-dto.ts`

### Outbound
- `adapters/marketplace-http.adapter.ts` — implements `MarketplaceContract`
  over HTTP using `HttpPort`.

## Dependency Diagram

```mermaid
graph LR
  M["marketplace-proxy"] --> Domain[domain]
  Domain --> Contracts[contracts]
  Domain --> Types[types]
  Inbound[inbound] --> Domain
  Outbound[outbound] --> Domain
  Outbound --> HttpPort[HttpPort]
  Outbound --> PackagesModule[packages]
```
