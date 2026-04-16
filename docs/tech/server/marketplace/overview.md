# Marketplace Server

## Stack
- **Runtime**: Node.js with Bun
- **Framework**: NestJS 11 with Fastify adapter
- **Database**: TypeORM with SQLite
- **API Layer**: tRPC with Zod validation
- **Authentication**: Auth0 JWKS verification with dev fallback (anonymous user) and auto-provisioning
- **Logging**: Pino

## Environment Variables
- Auth0 configuration for JWKS verification (issuer, audience, JWKS URI)
- Database connection settings for SQLite
- Server port (3001)
- Development mode flag for anonymous user fallback

## Build & Deploy
- Built with TypeScript (tsconfig.json)
- Output to `dist/` directory
- Deployed as a standalone Node.js process

## Port
- **3001**: HTTP listener for tRPC endpoints
