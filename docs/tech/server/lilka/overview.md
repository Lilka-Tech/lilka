# Lilka Server

## Stack
- **NestJS 11** with `@nestjs/platform-fastify` adapter
- **TypeORM** with SQLite
- **tRPC** (nestjs-trpc v11) for all RPC communication
- **Zod 4** for input/output validation
- **EventEmitter2** for event-driven architecture
- **Pino** (nestjs-pino) for structured logging
- **Vercel AI SDK** (`ai`) for AI provider integration
- **Auth0 SPA SDK** + `jose` JWKS for authentication

## Environment Variables
| Variable | Purpose | Default |
|----------|---------|---------|
| `PORT` | Server port | `3000` |
| `DATABASE_URL` | SQLite database path | `~/.lilka/lilka.db` |
| `AUTH0_DOMAIN` | Auth0 domain for JWT verification | — |
| `MARKETPLACE_API_URL` | Marketplace server URL | — |

## Build & Deploy
- **Bundle**: `esbuild` with treeshaking → `dist/lilka/main.js`
- **Compile**: `bun build --compile` → `dist/lilka/lilka` (standalone binary)
- **Deploy**: standalone binary, no Node.js runtime required

## Port
`3000` (default)
