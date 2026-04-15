# Lilka

## Product Summary
Lilka is a desktop-class AI development workspace: a React client paired with NestJS backends that orchestrate LLM providers, agents, skills, tools, and a marketplace. It targets developers who want to chat with AI, edit code with terminal/LSP integration, and compose multi-agent workflows.

## Architecture
Monorepo with a hexagonal (Ports & Adapters) backend organized as isolated domain modules that communicate only via contracts, an Atomic Design frontend (atoms/molecules/organisms/templates/pages) and tRPC as the sole client-server transport. See `structure/README.md` for pillar details.

## Applications

### Server Apps

| App | Port | Purpose |
|-----|------|---------|
| lilka | 3000 | Core API: agents, skills, tools, filesystem, terminal, MCP, model providers |
| marketplace | 3001 | Marketplace listings and user-published packages |

### Client Apps

| App | Purpose |
|-----|---------|
| lilka | React 19 + Vite desktop UI with chat, code, cowork and management modes |

## Module / Feature Index
- [Server: lilka](product/server/lilka/overview.md)
- [Server: marketplace](product/server/marketplace/overview.md)
- [Client: lilka](product/client/lilka/overview.md)

## Documentation Layout
- [`product/`](product/README.md) — what each module/feature does (business)
- [`structure/`](structure/README.md) — how the code is organized (architecture, diagrams)
- [`tech/`](tech/README.md) — stack, env vars, build and deployment notes
- `superpowers/` — internal plans and design specs (out of scope for this index)
