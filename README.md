# Lilka

Desktop-class AI development workspace. A React + Electron desktop app paired with NestJS backends that orchestrate LLM providers, agents, skills, tools, and a marketplace — built for developers who want to chat with AI, edit code with terminal/LSP integration, organize files with an AI co-pilot, and compose multi-agent workflows.

## Features

**Console** — Build and run multi-agent pipelines as visual DAGs. Configure agents with models, prompts, skills, and tool permissions. Watch executions stream in real time on a live kanban. Track agency versions and revert when needed.

**Chat** — Persisted conversations with multimodal support (text, images, audio, documents). Tool approval workflows. Shareable conversation links. Memory strategies for context retention across conversations.

**Code** — Integrated IDE with Monaco editor, terminal (xterm.js + bun-pty), LSP support, and agency-driven chat panel. File icon themes and color themes applied per workspace space. Git status integration.

**Cowork** — File manager with workspace file operations, git-ignore awareness, and directory navigation.

**Marketplace** — Discover, install, and publish agencies, skills, and appearance extensions. Appearance Marketplace for color themes and icon themes.

**Appearance** — Customizable color themes, file icon themes per workspace space, product icon themes, and workspace layout preferences. Extensions installed without executing any extension code.

## Architecture

Embedded monorepo with hexagonal (Ports & Adapters) backend, Atomic Design frontend, and tRPC as the sole client-server transport. Single `package.json`, single `tsconfig.json`, single `biome.json`.

```
lilka/
├── src/
│   ├── client/
│   │   ├── lilka/          # React 19 + Vite workspace app (web + Electron)
│   │   ├── website/        # Marketing website
│   │   └── shared/         # Shared client utilities
│   └── server/
│       ├── lilka/          # Core API (port 3000)
│       ├── api/            # Remote API (port 3001)
│       └── shared/         # Shared schemas, helpers, infrastructure
├── test/
│   ├── unit/               # Mirrors src/ structure
│   ├── integration/        # BDD-style, by scope
│   ├── e2e/                # UI interaction + DB assertions
│   ├── config/             # Test configuration (bunfig, knip, depcruise)
│   └── utils/              # Fixtures, helpers, factories
├── package.json
├── tsconfig.json
├── biome.json
└── dist/                   # Build output
```

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Bun |
| Backend | NestJS 11 + Fastify |
| Transport | tRPC (nestjs-trpc v11) |
| Validation | Zod 4 |
| Database | TypeORM + SQLite |
| Frontend | React 19 + Vite 8 |
| Desktop | Electron |
| Styling | Tailwind CSS + shadcn/ui + Radix |
| State | TanStack Query + tRPC React client |
| AI | Vercel AI SDK + 15 provider adapters |
| MCP | @modelcontextprotocol/sdk |
| Auth | Auth0 SPA SDK + JOSE JWT |
| Terminal | bun-pty + xterm.js |
| Billing | Stripe SDK |
| Lint/Format | Biome |
| Testing | bun test |

## Prerequisites

- [Bun](https://bun.sh) >= 1.1
- macOS or Linux (bun-pty requires Unix)
- Git

## Getting Started

```bash
# Clone
git clone <repo-url> lilka
cd lilka

# Install dependencies
bun install

# Start everything (server + remote API + Electron desktop app)
bun run start:dev
```

This starts three processes concurrently and opens the Lilka desktop window automatically:

| Process | URL | Description |
|---|---|---|
| Lilka Server | `http://localhost:3000` | Core API |
| Remote API | `http://localhost:3001` | Catalog, marketplace, identity, projects, and sharing API |
| Electron + Vite | `http://localhost:5173` (internal) | Vite dev server used by the Electron shell |

The marketplace client talks to the remote API through `/api/trpc` (proxied by Vite in dev). Port `5173` is the internal Vite dev server for Electron — you do not need to open it in a browser for normal use.

### Starting individual services

```bash
# Server only (with remote API URL configured)
bun run start:server:dev

# Electron desktop app (waits for server, then launches)
bun run start:electron:dev

# Optional: open DevTools in a detached window
LILKA_ELECTRON_DEVTOOLS=1 bun run start:electron:dev

# Remote API only
bun run start:api:dev

# Everything including the website
bun run start:all:dev
```

## Scripts

### Development

| Script | Description |
|---|---|
| `bun run start:dev` | Start server + remote API + Electron desktop app concurrently |
| `bun run start:server:dev` | Start lilka server with hot reload |
| `bun run start:electron:dev` | Start Electron desktop app with hot reload (waits for server) |
| `bun run start:client:dev` | Deprecated alias for `start:electron:dev` (browser-only dev is no longer the primary flow) |
| `bun run start:api:dev` | Start remote API on port 3001 |
| `bun run start:marketplace:dev` | Compatibility alias for `start:api:dev` |
| `bun run start:website:dev` | Start marketing website dev server |
| `bun run start:all:dev` | Start server, remote API, Electron, and website concurrently |

### Build

| Script | Description |
|---|---|
| `bun run build:client` | Build the client for production |
| `bun run build:website` | Build the marketing website |
| `bun run electron:dev` | Alias for `start:electron:dev` |
| `bun run electron:build` | Build Electron app for distribution |

### Code Quality

| Script | Description |
|---|---|
| `bun run typecheck` | TypeScript type checking (`tsc --noEmit`) |
| `bun run lint` | Biome lint + format check |
| `bun run lint:fix` | Biome auto-fix |
| `bun run check:knip` | Detect unused exports and dependencies |
| `bun run check:deadcode` | Detect dead code with ts-prune |
| `bun run check:depcruise` | Validate dependency rules |

### Testing

| Script | Description |
|---|---|
| `bun run test` | Run all tests |
| `bun run test:lilka` | Run all lilka tests (unit + integration + e2e) |
| `bun run test:lilka:unit` | Run lilka unit tests only |
| `bun run test:lilka:integration` | Run lilka integration tests (sequential) |
| `bun run test:lilka:e2e` | Run lilka e2e tests (sequential) |
| `bun run test:marketplace` | Run all marketplace tests |
| `bun run test:marketplace:unit` | Run marketplace unit tests only |
| `bun run test:marketplace:integration` | Run marketplace integration tests (sequential) |

### Code Generation

| Script | Description |
|---|---|
| `bun run trpc:generate` | Generate tRPC client types from lilka server (output: `src/client/lilka/trpc/server.ts`) |
| `bun run trpc:api:generate` | Generate tRPC client types from API server (output: `src/client/lilka/trpc/api.ts`) |

### Data

| Script | Description |
|---|---|
| `bun run seed` | Seed the database with demo data |

## Environment Variables

### Lilka Server (port 3000)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Server port |
| `STRIPE_SECRET_KEY` | — | Stripe API secret key |
| `STRIPE_WEBHOOK_SECRET` | — | Stripe webhook signing secret |
| `STRIPE_PRICE_PRO` | — | Stripe price ID for Pro plan |
| `STRIPE_PRICE_TEAM` | — | Stripe price ID for Team plan |

### Remote API (port 3001)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Server port |
| `DATABASE_URL` | — | PostgreSQL connection string (required in staging/production) |
| `DATABASE_SSL` | `false` | Enable SSL for PostgreSQL (`true` on managed providers) |
| `GOOGLE_CLIENT_ID` | — | Google OAuth client ID for sign-in |
| `API_JWT_SECRET` | — | Secret used to sign Lilka access tokens |
| `API_ACCESS_TOKEN_TTL` | `15m` | Access token lifetime (`15m`, `1h`, etc.) |
| `API_REFRESH_TOKEN_TTL_DAYS` | `7` | Refresh token lifetime in days |
| `DATABASE_MIGRATE_ON_START` | `false` | Run migrations on API boot (use `bun run db:api:migrate` instead) |
| `DATABASE_PATH` | `~/.lilka/lilka-api.db` | SQLite fallback path when `DATABASE_URL` is unset |
| `API_DEV_AUTH` | — | Dev-only mock auth (`true` in local/test only) |

### Client

Client-side configuration uses Vite env files (`.env`, `.env.local`). See `src/client/lilka/lib/env.ts`.

| Variable | Default | Description |
|---|---|---|
| `VITE_TRPC_URL` | `/trpc` | Lilka server tRPC endpoint |
| `VITE_API_URL` | `http://localhost:3001/trpc` | Marketplace API tRPC endpoint |
| `VITE_GOOGLE_CLIENT_ID` | — | Google OAuth client ID (Web application) |

## Project Structure

### Backend Modules (Lilka Server)

Each module follows hexagonal architecture: `domain/` (entities, contracts, use-cases, DTOs), `inbound/` (tRPC routers, formatters), `outbound/` (adapters, mappers).

| Module | Purpose |
|---|---|
| agencies | Multi-agent workflow orchestrators with visual DAG pipelines |
| agency-versions | Version tracking and rollback for agencies |
| agents | AI agent definitions with model, skill, and tool permissions |
| appearance-icons | File icon theme management and resolution |
| appearance-themes | Color theme management and installation |
| commands | Reusable command definitions for workflows |
| conversations | Persisted chat threads, share links, message history |
| filesystem | File system operations with MIME validation |
| filesystem-versioning | File version history and snapshots |
| filesystem-watcher | Real-time file system change detection |
| git-status | Git repository status tracking |
| improvements | AI-driven code improvement suggestions |
| lsp | Language Server Protocol integration |
| mcps | Model Context Protocol server management |
| memories | Conversation memory persistence |
| memory-strategies | Configurable memory retention strategies |
| messages | AI message streaming, subagent execution, tool approval |
| models | AI model definitions, capabilities, provider mappings |
| packages | Import/export for all domain entities |
| projects | Workspace project management |
| providers | AI provider management (OpenAI, Anthropic, Google, etc.) |
| scheduler | Background task scheduling (cron-based) |
| skills | File-based AI skill definitions with bash scripts |
| steps | Atomic execution units within agencies |
| tasks | Task execution with dependencies, streaming, and events |
| terminal | Terminal/shell process lifecycle (bun-pty) |
| tool-call-permissions | Tool invocation approval workflows |
| tools | Tool definitions, discovery, validation, workspace registry |
| triggers | Cron/watcher automation for scheduled tasks |
| user-settings | User settings and AI model preferences |

### Backend Modules (Remote API)

| Module | Purpose |
|---|---|
| agency-catalog | Agency discovery and publishing |
| appearance | Theme and icon pack catalog |
| projects | Shared project templates |
| skill-catalog | Skill discovery and publishing |
| users | User profiles and authentication |

### Frontend Features (Lilka Client)

| Feature | Description |
|---|---|
| console | Agency builder, agent config, marketplace, settings (appearance, models, providers) |
| chat | Conversation UI with streaming, multimodal input, share links |
| code | Monaco editor, terminal, LSP, agency-driven chat panel |
| cowork | File manager with workspace file operations, git-ignore awareness, and directory navigation |
| workspace-files | Workspace file tree, git-ignore awareness, file operations |
| appearance | Theme resolution, icon theme application |

## License

Lilka is **source-available** under the [Elastic License 2.0](LICENSE). You may use, copy, modify, create derivative works from, and redistribute the software, subject to the license terms.

You may not offer Lilka or a modified version as a hosted or managed service when customers receive access to a substantial set of Lilka's features or functionality. This preserves Lilka Tech's exclusive right to commercialize the Lilka hosting platform.

Because ELv2 includes this managed-service restriction, Lilka is not OSI-approved open-source software. The source remains public and open to community use and contributions under the terms above. The Lilka name and logo remain protected brand assets; see [NOTICE](NOTICE).
