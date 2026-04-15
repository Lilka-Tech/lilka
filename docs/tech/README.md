# Tech Documentation

Technology stack, runtime, environment variables and operational notes. Per-module tech details live in `tech/<server|client>/<app>/<module>/doc.md`.

## Stack

| Layer | Choice |
|-------|--------|
| Runtime | Bun |
| Backend framework | NestJS 11 + Fastify |
| Backend transport | tRPC (`nestjs-trpc`) |
| Persistence | TypeORM + SQLite (in-memory by default) |
| Frontend framework | React 19 + Vite 8 |
| Styling | Tailwind CSS + shadcn/ui + Radix primitives |
| State / data | TanStack Query + tRPC React client |
| LLM SDKs | Vercel AI SDK (`ai`) + per-provider adapters (`@ai-sdk/*`, OpenRouter, Ollama) |
| MCP | `@modelcontextprotocol/sdk` |
| Auth | Auth0 SPA SDK + JOSE JWT verification |
| Terminal | `bun-pty` / `node-pty` + xterm.js |
| Testing | `bun test` |
| Lint/format | Biome |

## Applications
- [Server: lilka](server/lilka/overview.md) — port 3000
- [Server: marketplace](server/marketplace/overview.md) — port 3001
- [Client: lilka](client/lilka/overview.md) — Vite dev server

## Environment Variables

Defined or consumed in the servers (see `src/server/shared/infrastructure/env/env.adapter.ts` and module-specific adapters):

| Var | Default | Used by |
|-----|---------|---------|
| `PORT` | `3000` (lilka) / `3001` (marketplace) | both servers |
| `NODE_ENV` | — | env adapter, exception filter, Auth0 middleware |
| `MARKETPLACE_API_URL` | `http://localhost:3001` | lilka → marketplace client |
| `DATABASE_URL` | `:memory:` | TypeORM (both servers) |
| `AUTH0_DOMAIN` | — | marketplace `marketplace-trpc.context.ts` |
| `SHELL` | `/bin/zsh` | lilka terminal module |

Client-side configuration (Auth0 domain/clientId, API URLs) comes from Vite env files — see `tech/client/lilka/overview.md`.

## Build & Run
- Dev (all): `bun run start:dev`
- Build client: `bun run build:client`
- Tests: `bun test`
- Lint: `bun run lint`
