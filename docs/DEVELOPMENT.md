# Developing Lilka

This guide contains the development information intentionally kept out of the
project README. Lilka is an embedded TypeScript monorepo with React clients,
Electron, NestJS services, and Bun tooling.

## Prerequisites

- [Bun](https://bun.sh) 1.1 or newer
- Git
- macOS or Linux (`bun-pty` currently requires a Unix environment)

## Start the development environment

```bash
git clone https://github.com/Lilka-Tech/lilka.git
cd lilka
bun install
bun run start:dev
```

`start:dev` generates both tRPC clients and starts:

| Process | Address | Purpose |
| --- | --- | --- |
| Local Lilka server | `http://localhost:3000` | Desktop product API and local SQLite data |
| Cloud API | `http://localhost:3001` | Identity, catalog, marketplace, sharing, and cloud operations |
| Electron/Vite | `http://localhost:5173` | Internal renderer development server |

The Vite address is internal to Electron and does not need to be opened in a
browser for normal development.

```bash
# Local server only
bun run --watch src/server/lilka/main.ts

# Desktop against the production Cloud API
bun run start:prd

# Marketing website
bun run start:website
```

## Environment

Copy `.env.example` for local server and Cloud API values. Copy
`src/client/lilka/.env.example` for Vite client values. Do not commit secrets.
Production and operational templates live in `src/infrastructure/env/`.

### Local server

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Local server port |
| `LILKA_DATABASE_PATH` | `~/.lilka/lilka.db` | Alternate local SQLite database |

Provider credentials and optional model settings are configured through Lilka's
provider interfaces or environment templates. Active prompts and configuration
can also be persisted in the local database, so source seeds are not always the
effective runtime value.

### Cloud API

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Cloud API port |
| `DATABASE_URL` | unset | PostgreSQL connection string |
| `DATABASE_SSL` | `false` | Enable managed PostgreSQL TLS |
| `GOOGLE_CLIENT_ID` | unset | Google OAuth client ID |
| `API_JWT_SECRET` | unset | Access-token signing secret |
| `API_ACCESS_TOKEN_TTL` | `15m` | Access-token lifetime |
| `API_REFRESH_TOKEN_TTL_DAYS` | `7` | Refresh-token lifetime in days |
| `DATABASE_MIGRATE_ON_START` | `false` | Run migrations during startup |
| `DATABASE_PATH` | `~/.lilka/lilka-api.db` | SQLite fallback without PostgreSQL |
| `API_DEV_AUTH` | unset | Local/test mock authentication only |

### Desktop client

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_TRPC_URL` | `/trpc` | Local server tRPC endpoint |
| `VITE_API_URL` | `http://localhost:3001/trpc` | Cloud API tRPC endpoint |
| `VITE_GOOGLE_CLIENT_ID` | unset | Public Google OAuth client ID |

## Commands

| Command | Purpose |
| --- | --- |
| `bun run start:dev` | Generate clients and start the desktop development environment |
| `bun run start:prd` | Run the desktop against the production Cloud API |
| `bun run start:website` | Start the marketing website |
| `bun run build` | Build the client, website, and runner |
| `bun run build:electron` | Package the Electron application |
| `bun run generate` | Generate local and Cloud API tRPC clients |
| `bun run typecheck` | Run TypeScript checks without emitting files |
| `bun run lint` | Check formatting and lint rules with Biome |
| `bun run check` | Run typecheck, Biome, Knip, and dependency boundaries |
| `bun run test` | Run the complete test suite |
| `bun run test:e2e` | Run browser end-to-end tests |
| `bun run test:soak` | Run the bounded Electron soak test |
| `bun run db:bootstrap` | Repair and seed a local Lilka database |
| `bun run db:migrate` | Run Cloud API SQL migrations |

Potentially long or newly authored tests must run through the process watchdog:

```bash
bun run test:bounded -- <command> [args...]
```

Do not leave Bun, Electron, Vite, or Lilka server processes running after
performance or end-to-end work.

## Repository structure

```text
lilka/
├── src/
│   ├── client/
│   │   ├── lilka/          # React and Electron desktop application
│   │   ├── website/        # Public website
│   │   └── shared/         # Shared client utilities
│   ├── server/
│   │   ├── lilka/          # Local product server
│   │   ├── api/            # Cloud API
│   │   ├── runner/         # Cloud execution worker
│   │   └── shared/         # Shared server contracts
│   ├── assets/             # Brand and packaging resources
│   └── infrastructure/     # Repository, database, deployment, and operations config
├── test/
│   ├── unit/
│   ├── integration/
│   ├── e2e/
│   ├── scripts/
│   └── utils/
├── package.json
└── tsconfig.json
```

## Pull-request validation

Run the smallest relevant tests while developing. Before requesting review:

```bash
bun run typecheck
bun run lint
bun run test:bounded -- bun test <relevant-test-paths>
```

Use `bun run check` when a change can affect dependency boundaries or public
exports. UI behavior should also be exercised in the real Electron application.
