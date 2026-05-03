# Relay Server

## Stack
- **NestJS 11** with `@nestjs/platform-fastify` adapter
- **tRPC** (nestjs-trpc) for all RPC communication
- **Pino** (nestjs-pino) for structured logging

## Environment Variables
| Variable | Purpose | Default |
|----------|---------|---------|
| `PORT` | Server port | `3002` |

## Build & Deploy
- Same build pipeline as the main Lilka server
- Standalone binary via `bun build --compile`

## Port
`3002` (default)
