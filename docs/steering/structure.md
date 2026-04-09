# Project Structure

```
src/
├── client/                    # Frontend apps
│   ├── lilka/                 # Main web app (React + Vite)
│   │   ├── components/        # Atomic Design hierarchy
│   │   │   ├── atoms/         # Basic UI elements (Button, Input, Icon, etc.)
│   │   │   ├── molecules/     # Composed components (ChatInput, ModelPicker, etc.)
│   │   │   ├── organisms/     # Feature sections (AgentDetail, ChatThread, etc.)
│   │   │   ├── templates/     # Page layouts (MainLayout)
│   │   │   └── pages/         # Route-level pages (Workspace)
│   │   ├── hooks/             # React hooks (useAgentChat, useExecution, etc.)
│   │   ├── contexts/          # React contexts (AuthContext)
│   │   ├── service/           # tRPC client setup
│   │   ├── types/             # Shared frontend types
│   │   ├── utils/             # Utility functions
│   │   └── tokens/            # Design tokens (CSS)
│   └── marketing/             # Marketing site
│
├── server/
│   └── modules/
│      ├── lilka/             # Main app server (NestJS)
│      │   ├── agencies/      # Multi-agent workflows
│      │   ├── agents/        # Agent CRUD & config
│      │   ├── commands/      # User-defined commands
│      │   ├── filesystem/    # File system access
│      │   ├── marketplace-client/  # Marketplace API client
│      │   ├── mcp/           # MCP server management
│      │   ├── messages/      # Chat/streaming messages
│      │   ├── models/        # LLM model registry
│      │   ├── packages/      # Import/export packages
│      │   ├── providers/     # LLM provider config
│      │   ├── skills/        # Reusable skill templates
│      │   ├── steps/         # Agency workflow steps
│      │   ├── tasks/         # Task execution engine
│      │   ├── tools/         # Built-in tool definitions
│      │   ├── triggers/      # Event-based triggers
│      │   ├── user-profile/  # User profile management
│      │   └── user-settings/ # User preferences
│      ├── marketplace/       # Marketplace server (separate NestJS app)
│      └── shared/            # Shared server utilities & schemas
│
└── middleware/
   ├── auth/                  # Auth guard (JWT validation)
   ├── filters/               # Exception filters
   └── trpc/                  # Auto-generated tRPC router (DO NOT EDIT)

test/
├── lilka/                     # Lilka app tests
│   ├── unit/
│   ├── integration/
│   └── e2e/
└── marketplace/               # Marketplace tests
    ├── unit/
    └── integration/
```

## Architecture Patterns

### Server: Hexagonal Architecture per Module
Each server domain module follows this structure:
- `domain/` — entities, services, mappers (business logic)
- `inbound/` — routers (tRPC), DTOs (Zod schemas)
- `outbound/` — seeds, external integrations

### Client: Atomic Design
Components are organized by complexity: atoms → molecules → organisms → templates → pages.

### Communication
Client ↔ Server communication is exclusively via tRPC. The router file at `src/middleware/trpc/server.ts` is auto-generated — run `bun run trpc:generate` after changing router definitions.
