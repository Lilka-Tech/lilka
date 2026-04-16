# Marketplace Server

## Module Map
- **users**: Seller profile management and auto-provisioning
- **listings**: Listing CRUD, lifecycle, package validation, and downloads

## Cross-Module Dependencies
- **listings** depends on **users** to validate seller identity and count published listings per seller

## App Dependency Diagram
```mermaid
graph TD
  Listings --> Users
```

## Shared Infrastructure Used
- NestJS 11 with Fastify adapter (HTTP layer)
- TypeORM with SQLite (database)
- tRPC (API layer)
- Zod (validation)
- Auth0 JWKS (authentication)
- Pino (logging)
- Port 3001 (HTTP listener)
