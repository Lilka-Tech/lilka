# Lilka

Desktop-class AI development workspace. A React client paired with NestJS backends that orchestrate LLM providers, agents, skills, tools, and a marketplace — built for developers who want to chat with AI, edit code with terminal/LSP integration, organize files with an AI co-pilot, and compose multi-agent workflows.

## Features

**Console** — Build and run multi-agent pipelines as visual DAGs. Configure agents with models, prompts, skills, and tool permissions. Watch executions stream in real time on a live kanban. Track agency versions and revert when needed.

**Chat** — Persisted conversations with multimodal support (text, images, audio, documents). Tool approval workflows. Shareable conversation links.

**Code** — Integrated IDE with Monaco editor, terminal (xterm.js + bun-pty), LSP support, and agency-driven chat panel. File icon themes and color themes applied per workspace space.

**Cowork** — AI-assisted file manager. Scout classifies files in the background, suggests organization, detects duplicates, and provides smart folder views.

**Marketplace** — Discover, install, and publish agencies, agents, skills, and appearance extensions. Appearance Marketplace for color themes and icon themes with local catalog, Open VSX (planned), and Lilka Marketplace (planned) sources.

**Appearance** — Customizable color themes, file icon themes per workspace space, product icon themes, and workspace layout preferences. Extensions installed without executing any extension code.

## Architecture

Embedded monorepo with hexagonal (Ports & Adapters) backend, Atomic Design frontend, and tRPC as the sole client-server transport. Single `package.json`, single `tsconfig.json`, single `biome.json`.

```
lilka/
├── src/
│   ├── client/
│   │   ├── lilka/          # React 19 + Vite workspace app
│   │   └── website/        # Marketing website
│   └── server/
│       ├── lilka/          # Core API (port 3000)
│       ├── marketplace/    # Marketplace API (port 3001)
│       └── shared/         # Shared schemas, helpers, infrastructure
├── test/
│   ├── unit/               # Mirrors src/ structure
│   ├── integration/        # BDD-style, by scope
│   ├── e2e/                # UI interaction + DB assertions
│   └── utils/              # Fixtures, helpers, factories
├── docs/
│   ├── product/            # What each module does (business)
│   ├── structure/          # How the code is organized (architecture)
│   └── tech/               # Stack, env vars, build notes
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

# Start everything (server + client + marketplace)
bun run start:dev
```

This starts three processes concurrently:

| Process | URL | Description |
|---|---|---|
| Lilka Server | `http://localhost:3000` | Core API |
| Marketplace Server | `http://localhost:3001` | Marketplace API |
| Lilka Client | `http://localhost:5173` | React workspace |

Open `http://localhost:5173` in your browser.

### Starting individual services

```bash
# Server only (with marketplace URL configured)
bun run start:server:dev

# Client only
bun run start:client:dev

# Marketplace server only
bun run start:marketplace:dev

# Everything including the website
bun run start:all:dev
```

## Scripts

### Development

| Script | Description |
|---|---|
| `bun run start:dev` | Start server + client + marketplace concurrently |
| `bun run start:server:dev` | Start lilka server with hot reload |
| `bun run start:client:dev` | Start Vite dev server for the client |
| `bun run start:marketplace:dev` | Start marketplace server on port 3001 |
| `bun run start:all:dev` | Start all services including the website |

### Build

| Script | Description |
|---|---|
| `bun run build:client` | Build the client for production |
| `bun run build:website` | Build the marketing website |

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

### Code Generation

| Script | Description |
|---|---|
| `bun run trpc:generate` | Generate tRPC client types from lilka server |
| `bun run trpc:marketplace:generate` | Generate tRPC types from marketplace server |

### Data

| Script | Description |
|---|---|
| `bun run seed` | Seed the database with demo data |

## Environment Variables

### Lilka Server (port 3000)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Server port |
| `MARKETPLACE_API_URL` | `http://localhost:3001` | Marketplace server URL |
| `AUTH0_DOMAIN` | — | Auth0 domain for JWT verification |
| `STRIPE_SECRET_KEY` | — | Stripe API secret key |
| `STRIPE_WEBHOOK_SECRET` | — | Stripe webhook signing secret |
| `STRIPE_PRICE_PRO` | — | Stripe price ID for Pro plan |
| `STRIPE_PRICE_TEAM` | — | Stripe price ID for Team plan |
| `SCOUT_SCHEDULER_ENABLED` | `true` | Enable Scout background file classification |
| `SCOUT_PROVIDER` | — | LLM provider for Scout |
| `SCOUT_MODEL_NAME` | — | Model ID for Scout |
| `SCOUT_API_KEY` | — | API key for Scout provider |

### Marketplace Server (port 3001)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Server port |
| `AUTH0_DOMAIN` | — | Auth0 domain for JWT verification |

### Client

Client-side configuration uses Vite env files (`.env`, `.env.local`). See `src/client/lilka/lib/env.ts`.

## Project Structure

### Backend Modules (Lilka Server)

Each module follows hexagonal architecture: `domain/` (entities, contracts, use-cases, DTOs), `inbound/` (tRPC routers, formatters), `outbound/` (adapters, mappers).

| Module | Purpose |
|---|---|
| agencies | Multi-agent workflow orchestrators with visual DAG pipelines |
| agents | AI agent definitions with model, skill, and tool permissions |
| appearance | Color themes, icon themes, marketplace catalog, extension installation |
| attachments | Uploaded files for chat and multimodal prompts |
| billing | Stripe checkout, subscriptions, and webhook sync |
| commands | Reusable command definitions for workflows |
| conversations | Persisted chat threads, share links, message history |
| cowork | AI-assisted file classification, smart folders, duplicate detection |
| filesystem | File system operations with MIME validation |
| marketplace-proxy | Proxy to the marketplace server via tRPC |
| mcp | Model Context Protocol server management |
| messages | AI message streaming, subagent execution, tool approval |
| models | AI model definitions, capabilities, provider mappings |
| packages | Import/export for all domain entities |
| providers | AI provider management (OpenAI, Anthropic, Google, etc.) |
| skills | File-based AI skill definitions with bash scripts |
| steps | Atomic execution units within agencies |
| tasks | Task execution with dependencies, streaming, and events |
| terminal | Terminal/shell process lifecycle (bun-pty) |
| tools | Tool definitions, discovery, validation, workspace registry |
| triggers | Cron/watcher automation for scheduled tasks |
| user-profile | User profile data |
| user-settings | User settings and AI model preferences |

### Frontend Features (Lilka Client)

| Feature | Description |
|---|---|
| console | Agency builder, agent config, marketplace, settings (appearance, models, providers) |
| chat | Conversation UI with streaming, multimodal input, share links |
| code | Monaco editor, terminal, LSP, agency-driven chat panel |
| cowork | File manager with AI classification, smart folders, duplicate detection |

## Documentation

Detailed documentation lives in `docs/`:

- [`docs/product/`](docs/product/README.md) — What each module does (business rules, user stories)
- [`docs/structure/`](docs/structure/README.md) — How the code is organized (architecture, Mermaid diagrams, contracts)
- [`docs/tech/`](docs/tech/README.md) — Stack details, environment variables, build notes

## License

Lilka is source-available under the **Business Source License 1.1**. Free for personal, educational, non-commercial, and content-creation purposes (videos, demos, tutorials, reviews).

A separate commercial license is required for commercial, business, or organizational use.

See [LICENSE](LICENSE) for full terms and [COMMERCIAL.md](COMMERCIAL.md) for commercial licensing.
