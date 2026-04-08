# Tech Stack

## Runtime & Package Manager
- **Bun** — runtime and test runner
- **TypeScript** (strict mode, `ES2022` target, `NodeNext` module resolution)

## Backend
- **NestJS** on **Fastify** adapter
- **tRPC** via `nestjs-trpc` for type-safe client-server communication
- **TypeORM** with **SQLite** for persistence
- **Zod** for DTO validation (tRPC schemas)
- **Vercel AI SDK** (`ai` package) for LLM provider integrations
- **MCP SDK** (`@modelcontextprotocol/sdk`) for tool integrations
- **Pino** for structured logging (`nestjs-pino`)
- **Auth0** for authentication (`jose` for JWT, `@auth0/auth0-spa-js` on client)

## Frontend
- **React 19** with **Vite**
- **tRPC React Query** (`@trpc/react-query` + `@tanstack/react-query`)
- **dnd-kit** for drag-and-drop
- **react-markdown** + **react-syntax-highlighter** for rendering

## Code Quality
- **Biome** for linting and formatting (not ESLint/Prettier)
- 2-space indent, single quotes, trailing commas, LF line endings, 100 char line width

## Path Alias
- `@/*` maps to `src/*` (configured in both `tsconfig.json` and Vite)

## Common Commands

| Task | Command |
|---|---|
| Dev (full stack) | `bun run start:dev` |
| Dev (server only) | `bun run start:server:dev` |
| Dev (client only) | `bun run start:client:dev` |
| Dev (marketplace) | `bun run dev:marketplace` |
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
