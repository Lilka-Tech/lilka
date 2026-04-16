# Users Module

## Stack
- TypeORM entity: `MarketplaceUserEntity` (id, auth0Id, displayName, email, avatarUrl, bio, createdAt, updatedAt)
- tRPC procedures with Zod validation
- Auth0 JWKS authentication middleware

## Environment Variables
- Auth0 JWKS configuration (shared with app-level auth)
- No module-specific environment variables

## External Integrations
- **Auth0**: Identity provider for user authentication and profile data (email, auth0Id)

## Ports Used
- No dedicated ports; served through the app-level tRPC endpoint on port 3001
