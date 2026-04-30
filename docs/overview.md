# Lilka

## Product Summary
Lilka is a desktop-class AI development workspace: a React client paired with NestJS backends that orchestrate LLM providers, agents, skills, tools, and a marketplace. It targets developers who want to chat with AI, edit code with terminal/LSP integration, organize files with an AI co-pilot, and compose multi-agent workflows.

## Architecture
Monorepo with a hexagonal (Ports & Adapters) backend organized as isolated domain modules that communicate only via contracts, an Atomic Design frontend (atoms/molecules/organisms/templates/pages) and tRPC as the sole client-server transport. See `structure/README.md` for pillar details.

## Applications

### Server Apps

| App | Port | Purpose |
|-----|------|---------|
| lilka | 3000 | Core API: agents, agencies (DAG), appearance (themes, icons, marketplace), skills, tools, filesystem, terminal, LSP, MCP, model providers, conversations, agency versioning, cowork (AI-assisted file classification) |
| marketplace | 3001 | Marketplace listings and user-published packages |

### Client Apps

| App | Purpose |
|-----|---------|
| lilka | React 19 + Vite desktop UI with four coexisting modes — Console (agencies/agents/marketplace), Chat (persisted conversations), Cowork (Finder + AI), Code (IDE with agency-driven chat). Settings live as a global overlay (⌘,). |

## Module / Feature Index
- [Server: lilka](product/server/lilka/overview.md)
- [Server: marketplace](product/server/marketplace/overview.md)
- [Client: lilka](product/client/lilka/overview.md)

## Documentation Layout
- [`product/`](product/README.md) — what each module/feature does (business)
- [`structure/`](structure/README.md) — how the code is organized (architecture, diagrams)
- [`tech/`](tech/README.md) — stack, env vars, build and deployment notes
