# Lilka Architecture

Lilka is a desktop-first environment for agents and multi-agent workflows. The
desktop product owns agents, prompts, tools, skills, memory, project context, and
execution history. External execution backends execute on behalf of those Lilka
resources; they do not become separate owners of them.

## System boundaries

- **Desktop client** provides Chat, Code, Cowork, Console, Workshop, and
  Marketplace experiences through React and Electron.
- **Local Lilka server** owns desktop data and behavior through NestJS modules,
  ports and adapters, tRPC, and local SQLite persistence.
- **Cloud API** owns accounts, tenant-aware catalogs, sharing, billing,
  entitlements, and remote execution coordination.
- **Runner** executes cloud work from durable requests and publishes artifacts
  back through controlled boundaries.
- **Website** presents the product and its public legal terms but does not own
  desktop runtime behavior.

## Backend model

Backend modules follow a ports-and-adapters structure:

- `domain/` contains entities, policies, contracts, services, and use cases.
- `inbound/` exposes validated tRPC or HTTP interfaces.
- `outbound/` implements persistence and external-system adapters.

tRPC is the primary transport between the desktop client and NestJS services.
Public cloud endpoints use explicit REST contracts where external callers need
a stable boundary.

## Technology

| Layer | Technology |
| --- | --- |
| Runtime | Bun |
| Backend | NestJS 11 and Fastify |
| Internal transport | tRPC with generated clients |
| Validation | Zod 4 |
| Persistence | TypeORM with SQLite locally and PostgreSQL for cloud services |
| Frontend | React 19 and Vite 8 |
| Desktop | Electron |
| UI | Tailwind CSS, shadcn/ui, and Radix |
| Remote state | TanStack Query |
| AI | Vercel AI SDK and provider adapters |
| Agent protocols | Model Context Protocol and Agent Client Protocol |
| Editor and terminal | Monaco, language servers, bun-pty, and xterm.js |
| Authentication | Google OAuth and JOSE JWT |
| Billing | Stripe HTTP integration |
| Quality | TypeScript, Biome, Knip, dependency-cruiser, Bun test, and Playwright |

## Product module map

The local server groups behavior by product ownership rather than by transport.
Major areas include agents and agencies, versioned workflows, conversations and
messages, project-scoped filesystem and Git operations, memories and memory
strategies, models and providers, tools and permissions, skills and packages,
tasks and steps, triggers and scheduling, LSP and terminal integration, and
appearance extensions.

The Cloud API owns tenant-aware agency, skill, and appearance catalogs together
with users, authentication, billing, entitlements, usage, public integrations,
shared projects, and cloud execution coordination. The desktop Marketplace is a
client of these cloud-owned contracts; it does not bypass tenant or entitlement
boundaries.

## Ownership rules

- Projects define hard filesystem boundaries. Code and file tools must not expose
  sibling paths outside the configured project folder.
- Memory extraction is post-chat and scope-aware: user, project, agency, or agent.
- Improvement Manager work changes prompts, skills, and proposals; it does not
  silently rewrite runtime ownership.
- ACP is an execution backend for a Lilka-owned agent. The Lilka agent continues
  to own its prompt, tools, skills, and memory.
- ACP-native model or mode options are configured on the agent and are not part
  of Lilka's provider/model selector.
- The Cloud API and runner must preserve tenant isolation at every externally
  addressable boundary.

## Frontend model

The desktop client uses feature-oriented React modules and shared UI primitives.
Remote state is transported through generated tRPC clients and TanStack Query.
Electron owns native integration such as application lifecycle and desktop
packaging; the renderer must not receive unrestricted native capabilities.

## Persistence and runtime truth

Source seeds establish defaults, while the active local runtime can persist
configuration and prompts in `~/.lilka/lilka.db`. Runtime-sensitive changes must
validate both source configuration and the effective database-backed state.

For setup, commands, and validation, see [DEVELOPMENT.md](DEVELOPMENT.md).
