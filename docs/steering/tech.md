# Tech Stack

## Runtime & Package Manager
- **Bun** — runtime, package manager, and test runner
- **TypeScript** (strict mode, `ES2022` target, `NodeNext` module resolution)
- Decorators enabled (`experimentalDecorators` + `emitDecoratorMetadata`)

## Backend

### Framework
- **NestJS** on **Fastify** adapter (not Express)
- Modular monolith: 17 domain modules + workspace-tools + marketplace-client
- **EventEmitterModule** for inter-module event-driven communication

### API Layer
- **tRPC** via `nestjs-trpc` for type-safe client-server communication
- Decorators: `@Router()`, `@Query()`, `@Mutation()`, `@Subscription()`, `@Input()`
- **21 routers** auto-generated into `src/middleware/trpc/server.ts`
- Subscriptions for real-time: messages stream, task progress, terminal I/O, LSP events
- **Zod** for DTO validation (all request/response schemas)

### Database
- **TypeORM** with **SQLite** (`~/.lilka/lilka.db`)
- `autoLoadEntities: true`, `synchronize: true`
- 50+ entities across all modules
- Embedded columns (generation-config.embed) for shared column sets
- UUID primary keys, cascade deletes on relations

### AI Integration
- **Vercel AI SDK** (`ai` package) for LLM provider integrations (13+ providers)
- Chunk-based streaming with 6 specialized handlers:
  - `text-delta.handler.ts` — incremental text
  - `reasoning.handler.ts` — extended thinking blocks
  - `tool.handler.ts` — tool invocations
  - `subagent-tool.handler.ts` — subagent spawning
  - `step.handler.ts` — workflow step events
  - `passthrough.handler.ts` — provider-specific events
- **MCP SDK** (`@modelcontextprotocol/sdk`) for external tool integrations
- Subagent execution engine for multi-agent orchestration

### Real-time
- **WebSocket** via Fastify plugin for terminal PTY I/O
- tRPC subscriptions for streaming AI responses, task progress, LSP events

### Logging & Auth
- **Pino** for structured logging (`nestjs-pino` with `pino-pretty`)
- **Auth0** for authentication
- **jose** for JWT verification (JWKS-based)
- Auth guard extracts `auth0Id` from Bearer token

### Tool System
- Dynamic tool registry with auto-discovery
- Tool groups with permissions-based access
- 9 workspace tool providers (agencies, agents, commands, MCP, skills, steps, tasks, triggers)
- Built-in tool seeds: file system (4), git (6), general (3), AI-specific (1)

## Frontend

### Core
- **React 19** with **Vite** (dev server + production build)
- **tRPC React Query** (`@trpc/react-query` + `@tanstack/react-query`)
- No traditional router — mode-based UI switching via `AppModeContext`
- `React.lazy()` for code-splitting mode views

### State Management
- React Context API (nested providers):
  - `TRPCProvider` → `AuthProvider` → `AppModeProvider` → `ProjectProvider` → `EditorProvider` → `TerminalProvider` → `WorkspaceProvider`
- Mode-specific contexts within each mode view
- `localStorage` for persisting active mode

### UI Architecture
- **Atomic Design**: atoms → molecules → organisms → templates → pages
- **Shell layer**: AppShell + ModeSwitcher (application frame)
- **4 operational modes**: Code, Chat, Cowork, Management
- Each mode has its own component hierarchy, contexts, and hooks

### Editor & Terminal
- **Monaco Editor** for code editing (Code mode + Cowork SkillIDE)
- **LSP integration** via tRPC subscription
- **PTY terminal** via WebSocket (Code mode BottomPanel)

### Libraries
- **dnd-kit** for drag-and-drop (Kanban, workflow builder)
- **react-markdown** + **react-syntax-highlighter** for message rendering
- **@auth0/auth0-spa-js** for client-side authentication

### Design System
- CSS custom properties (design tokens) in `tokens/tokens.css`
- Dark theme: blacks (#0a0a0a → #252525), whites (#c8c8c8 → #e0e0e0)
- 6 surface levels, status colors, spacing scale, shadow scale
- Component-level CSS files (74 total)
- No CSS framework — hand-crafted styles

### Streaming Architecture
- `executeStream()` utility for SSE stream fetching
- `useStreamEventHandler` hook tracks streaming state:
  - `MessagePart` union type: `reasoning | tool-call | text | subagents`
  - `SubagentState`: id, depth, role, text, status
  - `ToolCallState`: toolName, args, result, status
- Stream parser for event discrimination

## Code Quality
- **Biome** for linting and formatting (replaces ESLint + Prettier)
- 2-space indent, single quotes, trailing commas, LF line endings, 100 char line width
- Organized imports enforced
- Disabled rules: a11y, `noExplicitAny`, some style rules

## Path Alias
- `@/*` maps to `src/*` (configured in both `tsconfig.json` and Vite)

## Multi-Service Architecture

| Service | Port | Purpose |
|---------|------|---------|
| Lilka Server | 3000 | Main backend (NestJS + Fastify) |
| Lilka Client | 5173 | Frontend dev server (Vite) |
| Marketplace Server | 3001 | Separate marketplace backend |

All three run concurrently via `bun run start:dev` (uses `concurrently`).

## Common Commands

| Task | Command |
|---|---|
| Dev (full stack — 3 services) | `bun run start:dev` |
| Dev (server only) | `bun run start:server:dev` |
| Dev (client only) | `bun run start:client:dev` |
| Dev (marketplace) | `bun run start:marketplace:dev` |
| Build client | `bun run build:client` |
| Lint | `bun run lint` |
| Lint + fix | `bun run lint:fix` |
| Type check | `bun run typecheck` |
| All tests | `bun run test` |
| Lilka unit tests | `bun run test:lilka:unit` |
| Lilka integration tests | `bun run test:lilka:integration` |
| Lilka e2e tests | `bun run test:lilka:e2e` |
| Marketplace unit tests | `bun run test:marketplace:unit` |
| Marketplace integration tests | `bun run test:marketplace:integration` |
| Regenerate tRPC router | `bun run trpc:generate` |

## Test Configuration
- **Runner**: Bun (`bun:test`)
- **Config**: `bunfig.toml` per package (lilka, marketplace)
- **Structure**: mirrors `src/` — `test/lilka/unit/client/`, `test/lilka/unit/server/`, etc.
- **Integration tests**: run with `--serial` flag
- **E2E tests**: run with `--serial` flag
