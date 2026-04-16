# Listings Module

## Stack
- TypeORM entity: `ListingEntity` (id, sellerId, type, title, description, tags, price, currency, status, packageJson, downloadCount, createdAt, updatedAt, publishedAt)
- tRPC procedures with Zod validation
- Zod schema: `LilkaPackageSchema` for package validation on publish

## Environment Variables
- No module-specific environment variables

## External Integrations
- None (fully self-contained within the marketplace server)

## Ports Used
- No dedicated ports; served through the app-level tRPC endpoint on port 3001
