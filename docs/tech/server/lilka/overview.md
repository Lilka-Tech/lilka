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
- **Stripe SDK** for billing checkout/subscription sync
- **node-cron + chokidar** for Scout background file classification

## Environment Variables
| Variable | Purpose | Default |
|----------|---------|---------|
| `PORT` | Server port | `3000` |
| `DATABASE_URL` | SQLite database path | `~/.lilka/lilka.db` |
| `AUTH0_DOMAIN` | Auth0 domain for JWT verification | — |
| `MARKETPLACE_API_URL` | Marketplace server URL | — |
| `MULTIMODAL_ATTACHMENTS_ENABLED` | Enables sending attachment bytes/parts to AI stream | `true` |
| `SCOUT_SCHEDULER_ENABLED` | Enables Scout background scheduler | `true` |
| `SCOUT_SCAN_INTERVAL_CRON` | Cron expression for Scout queue processing | `*/5 * * * *` |
| `SCOUT_MAX_BATCH` | Max files/jobs processed per Scout pass | `25` |
| `SCOUT_RECENT_PATH_LIMIT` | Recent watched folders considered by Scout | `25` |
| `SCOUT_PROVIDER` | Provider name for Scout LLM fallback | — |
| `SCOUT_MODEL_NAME` | Model id for Scout LLM fallback | — |
| `SCOUT_API_KEY` | API key for Scout provider | — |
| `SCOUT_BASE_URL` | Optional Scout provider base URL | — |
| `STRIPE_SECRET_KEY` | Stripe API secret key | — |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret | — |
| `STRIPE_PRICE_PRO` | Stripe recurring price id for Pro | — |
| `STRIPE_PRICE_TEAM` | Stripe recurring price id for Team | — |
| `BILLING_SUCCESS_URL` | Checkout success redirect | `http://localhost:5173/settings?billing=success` |
| `BILLING_CANCEL_URL` | Checkout cancel redirect | `http://localhost:5173/settings?billing=cancelled` |

## Build & Deploy
- **Bundle**: `esbuild` with treeshaking → `dist/lilka/main.js`
- **Compile**: `bun build --compile` → `dist/lilka/lilka` (standalone binary)
- **Deploy**: standalone binary, no Node.js runtime required

## Port
`3000` (default)
