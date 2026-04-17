# Marketplace Proxy

## Dependencies
- `packages` (for `PackageImportService`)
- `HttpPort` (global via `HttpModule`)
- `EnvAdapter` (global via `EnvModule`)

## Dependents
- Lilka tRPC AppRouter (via `nestjs-trpc` generation).
- Client `MarketplaceDashboard` feature (indirectly via tRPC).

## Contracts Exposed
- `MarketplaceContract` (abstract class)

## Contracts Consumed
- `PackageImportService` (concrete service from the `packages` module)

## Dependency Diagram

```mermaid
graph LR
  MarketplaceProxy --> Packages
  MarketplaceProxy --> HttpPort
  MarketplaceProxy --> EnvAdapter
  MarketplaceProxy -- tRPC proxy --> MarketplaceServer[Marketplace Server :3001]
```

## Structural Exception: no `domain/entities/` or `domain/repositories/`

This module owns no persisted state — it is a proxy/orchestrator module. All
state lives either in the remote marketplace server or in the local `packages`
module. It therefore ships only `domain/contracts/` and `domain/types/`.
