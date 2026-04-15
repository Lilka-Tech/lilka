# Structure Documentation

Architectural view of the codebase: layout, contracts, diagrams and dependencies. Mirrors `product/` and `tech/`; every module/feature has a `doc.md` here with a Mermaid diagram.

## Architectural Pillars

### Hexagonal Backend (Ports & Adapters)
Each server module is a self-contained bounded context split into `domain/`, `inbound/` (tRPC routers, HTTP controllers) and `outbound/` (TypeORM repositories, adapters). Modules never import each other's internals; they communicate through abstract contracts exposed via Nest providers. See the monorepo-architecture skill `references/server-structure.md` and `references/hexagonal.md` for the full model.

### Atomic Design Frontend
The React app organizes UI into `atoms/` (primitives), `molecules/` (composed), `organisms/` (feature-rich), `templates/` (layouts) and `pages/`. Feature folders under `src/client/lilka/features/<feature>/` own their own hooks, contexts and tRPC usage. See `references/client-structure.md` and `references/atomic-design.md`.

### tRPC-only Client-Server Contract
Clients never hit REST endpoints directly; all communication flows through tRPC routers generated from the NestJS server via `nestjs-trpc`. Auth is handled in tRPC context middleware. See `references/trpc.md`.

## Indexes
- [Server: lilka](server/lilka/overview.md)
- [Server: marketplace](server/marketplace/overview.md)
- [Client: lilka](client/lilka/overview.md)

## Conventions
- Every `doc.md` follows the template in `references/docs-templates.md`.
- Structure docs require a Mermaid diagram.
- Cross-module dependencies are declared via Contracts Exposed / Consumed.
