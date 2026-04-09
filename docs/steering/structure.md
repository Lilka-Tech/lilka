# Project Structure

```
src/
├── client/
│   ├── lilka/                              # Main web app (React + Vite)
│   │   ├── App.tsx                         # Root component — nested provider stack
│   │   ├── main.tsx                        # Entry point (ReactDOM + StrictMode)
│   │   ├── config.ts                       # Client config (TRPC_URL)
│   │   │
│   │   ├── components/                     # Shared Atomic Design components
│   │   │   ├── atoms/                      # Base UI primitives
│   │   │   │   ├── Avatar/                 # User/agent avatar
│   │   │   │   ├── Badge/                  # Status/label badges
│   │   │   │   ├── Button/                 # Action buttons
│   │   │   │   ├── CollapsibleBlock/       # Expandable content block
│   │   │   │   ├── FileAttachmentChip/     # Attached file indicator
│   │   │   │   ├── Icon/                   # Icon system (IconName type, 50+ icons)
│   │   │   │   ├── Input/                  # Text input fields
│   │   │   │   ├── LoginButton/            # Auth0 login button
│   │   │   │   ├── Select/                 # Dropdown select
│   │   │   │   └── Typography/             # Text rendering
│   │   │   │
│   │   │   ├── molecules/                  # Composed components
│   │   │   │   ├── Card/                   # Content card
│   │   │   │   ├── ChatInput/              # Message input with file attachments
│   │   │   │   ├── ChatMessage/            # Message display (compound component)
│   │   │   │   │   ├── ChatMessage.tsx     # Main: user/assistant/error rendering
│   │   │   │   │   ├── CodeBlock.tsx       # Syntax-highlighted code
│   │   │   │   │   ├── CopyButton.tsx      # Copy to clipboard
│   │   │   │   │   ├── ThinkingBlock.tsx   # Reasoning/thinking display
│   │   │   │   │   ├── SubagentBlock.tsx   # Subagent state rendering
│   │   │   │   │   └── ToolCallBlock.tsx   # Tool invocation display
│   │   │   │   ├── ConfirmDialog/          # Confirmation modal
│   │   │   │   ├── EmptyState/             # Empty content placeholder
│   │   │   │   ├── FormField/              # Form field with label
│   │   │   │   └── Toast/                  # Toast notifications (with useToast hook)
│   │   │   │
│   │   │   └── shell/                      # Application shell (layout frame)
│   │   │       ├── AppShell.tsx            # Main layout: header + mode content
│   │   │       ├── AppShell.css
│   │   │       ├── ModeSwitcher.tsx        # Mode navigation dropdown
│   │   │       └── ModeSwitcher.css
│   │   │
│   │   ├── modes/                          # Lazy-loaded application modes
│   │   │   ├── code/                       # IDE mode
│   │   │   │   ├── CodeView.tsx            # Mode entry point
│   │   │   │   ├── ChatView.tsx            # Chat panel within IDE
│   │   │   │   ├── contexts/               # EditorContext, ProjectContext, TerminalContext
│   │   │   │   ├── hooks/                  # useMonacoEditor, useLSP, useTerminal, etc.
│   │   │   │   ├── constants/              # Keybindings, panel defaults
│   │   │   │   └── components/
│   │   │   │       ├── atoms/              # ActivityBarIcon
│   │   │   │       ├── molecules/          # FileTreeNode
│   │   │   │       ├── organisms/          # ActivityBar, EditorArea, LeftSidebar,
│   │   │   │       │                       # RightSidebar, BottomPanel, StatusBar,
│   │   │   │       │                       # FolderBrowser
│   │   │   │       ├── templates/          # IDELayout (3-pane layout)
│   │   │   │       └── pages/              # Workspace
│   │   │   │
│   │   │   ├── chat/                       # Simple chat mode
│   │   │   │   ├── ChatView.tsx            # Mode entry point
│   │   │   │   └── ChatView.css
│   │   │   │
│   │   │   ├── cowork/                     # Collaborative workspace mode (most complex)
│   │   │   │   ├── CoworkView.tsx          # Mode entry point
│   │   │   │   ├── hooks/                  # useAgentChat, useAgencyChat, useKanbanTasks,
│   │   │   │   │                           # useModels, useExecution, useFileExplorer, etc.
│   │   │   │   └── components/
│   │   │   │       ├── atoms/              # ModalityBadges
│   │   │   │       ├── molecules/          # ChatResponse, CommandInput, DetailPageShell,
│   │   │   │       │                       # FileItem, ModelPicker, PanelHeader, TabItem
│   │   │   │       ├── organisms/          # (20+ complex components)
│   │   │   │       │   ├── AgenciesDashboard/
│   │   │   │       │   ├── AgencyDetail/   # Includes KanbanBoard/, WorkflowBuilder/
│   │   │   │       │   ├── AgentDetail/    # Config, Definition, Test tabs
│   │   │   │       │   ├── AgentsDashboard/
│   │   │   │       │   ├── ChatThread/     # With AgentHistorySidebar
│   │   │   │       │   ├── CommandPalette/
│   │   │   │       │   ├── CommandsDashboard/
│   │   │   │       │   ├── EditorPane/
│   │   │   │       │   ├── FileBrowser/
│   │   │   │       │   ├── FileTree/
│   │   │   │       │   ├── HistoryPanel/
│   │   │   │       │   ├── QuickView/
│   │   │   │       │   ├── SettingsBalloon/ # General, Models, Providers, MCP settings
│   │   │   │       │   ├── SkillsDashboard/ # Full Skill IDE
│   │   │   │       │   ├── TasksDashboard/
│   │   │   │       │   ├── TriggersDashboard/
│   │   │   │       │   └── UserProfilePage/
│   │   │   │       ├── templates/          # MainLayout
│   │   │   │       └── pages/              # Workspace (with WorkspaceContext, panel-registry)
│   │   │   │
│   │   │   └── management/                 # Settings & marketplace mode
│   │   │       ├── ManagementView.tsx      # Mode entry point
│   │   │       ├── MarketplaceDashboard.tsx
│   │   │       └── SettingsPage.tsx
│   │   │
│   │   ├── contexts/                       # Global React contexts
│   │   │   ├── AppModeContext.tsx           # Mode state ('code'|'chat'|'cowork'|'management')
│   │   │   └── AuthContext.tsx             # Auth0 authentication
│   │   │
│   │   ├── hooks/                          # Shared React hooks
│   │   │   ├── useAttachments.ts           # File attachment management
│   │   │   ├── useAutoScroll.ts            # Auto-scroll behavior
│   │   │   ├── useConfirm.ts              # Confirmation dialog state
│   │   │   ├── useDebounce.ts             # Input debouncing
│   │   │   ├── useFilteredList.ts         # List filtering logic
│   │   │   ├── useStreamEventHandler.ts   # Stream event processing (core streaming)
│   │   │   ├── useStreamExecution.ts      # Stream execution state
│   │   │   └── index.ts
│   │   │
│   │   ├── service/                        # tRPC client setup
│   │   │   └── index.tsx                   # TRPCProvider, QueryClient, HTTP links
│   │   │
│   │   ├── types/                          # Frontend type definitions
│   │   │   ├── index.ts                    # Agency, ChatMessage, SubagentState,
│   │   │   │                               # ToolCallState, MessagePart, etc.
│   │   │   └── monaco-workers.d.ts         # Monaco Editor worker types
│   │   │
│   │   ├── utils/                          # Utility functions
│   │   │   ├── stream.ts                   # executeStream() — SSE stream fetching
│   │   │   ├── stream-parser.ts            # Stream event parsing
│   │   │   └── model-grouping.ts           # Model categorization by provider
│   │   │
│   │   ├── tokens/                         # Design system
│   │   │   └── tokens.css                  # CSS custom properties (dark theme)
│   │   │                                   # Surfaces, colors, spacing, typography, shadows
│   │   │
│   │   └── constants/
│   │       └── provider-colors.ts          # Color mapping per LLM provider
│   │
│   └── marketing/                          # Marketing site (static)
│       └── index.html
│
├── server/
│   ├── lilka/                              # Main app server (NestJS + Fastify)
│   │   ├── main.ts                         # Server bootstrap (Fastify, CORS, WebSocket)
│   │   ├── app.module.ts                   # Root module (imports all domain modules)
│   │   ├── auth/
│   │   │   └── lilka-trpc.context.ts       # tRPC context with Auth0 JWT extraction
│   │   │
│   │   ├── agencies/                       # Agency management
│   │   │   ├── domain/entities/            # agency.entity.ts
│   │   │   ├── domain/services/            # agency.service, deletion, output-writer
│   │   │   ├── inbound/dtos/              # agency.dtos.ts (Zod)
│   │   │   └── inbound/routers/           # agency.router.ts
│   │   │
│   │   ├── agents/                         # Agent definitions
│   │   │   ├── domain/entities/            # agent.entity, agent-tool-permission.entity
│   │   │   ├── domain/services/            # agent.service, agent-relations.service
│   │   │   ├── domain/mappers/            # agent.mapper
│   │   │   ├── inbound/                   # dtos, routers
│   │   │   └── outbound/seed/             # agent.seed
│   │   │
│   │   ├── commands/                       # Command management
│   │   │   ├── domain/                    # entity, mapper, service
│   │   │   └── inbound/                   # dtos, routers
│   │   │
│   │   ├── filesystem/                     # File system operations
│   │   │   ├── domain/services/           # filesystem.service
│   │   │   └── inbound/                   # dtos, routers (listDir, read, write, stat)
│   │   │
│   │   ├── lsp/                            # Language Server Protocol
│   │   │   ├── domain/services/           # lsp-manager.service
│   │   │   ├── domain/types/              # lsp.types
│   │   │   └── inbound/                   # dtos, routers (with subscription)
│   │   │
│   │   ├── mcp/                            # Model Context Protocol servers
│   │   │   ├── domain/entities/           # mcp.entity
│   │   │   ├── domain/services/           # mcp.service, mcp.registry
│   │   │   └── inbound/                   # dtos, routers
│   │   │
│   │   ├── messages/                       # Chat & AI streaming (most complex module)
│   │   │   ├── domain/entities/           # message.entity
│   │   │   ├── domain/contracts/          # ai.contract (interface)
│   │   │   ├── domain/services/           # message.service, message-history.service,
│   │   │   │                              # tool-set-builder.service,
│   │   │   │                              # subagent-executor.service
│   │   │   ├── domain/mappers/            # message.mapper
│   │   │   ├── domain/types/              # stream-events types
│   │   │   ├── inbound/                   # dtos (messages + stream), routers (subscription)
│   │   │   └── outbound/
│   │   │       ├── adapters/              # ai.adapter
│   │   │       │   └── chunk-handlers/    # 6 handlers: text-delta, reasoning, tool,
│   │   │       │                          # subagent-tool, step, passthrough
│   │   │       ├── ports/                 # ai.port (interface)
│   │   │       ├── types/                 # ai-settings, subagent types
│   │   │       └── constants/             # file constants
│   │   │
│   │   ├── models/                         # LLM model registry
│   │   │   ├── domain/                    # entity, mapper, service
│   │   │   ├── inbound/                   # dtos, routers
│   │   │   └── outbound/seed/             # models.seed, model-capability.seed,
│   │   │                                  # openrouter-provider-map config
│   │   │
│   │   ├── providers/                      # LLM provider configuration
│   │   │   ├── domain/                    # entity, mapper, service
│   │   │   ├── inbound/                   # dtos, routers (includes syncAllModels)
│   │   │   └── outbound/seed/             # provider.seed, providers.config
│   │   │
│   │   ├── skills/                         # Skill templates & execution
│   │   │   ├── domain/entities/           # skill, skill-group, skill-file entities
│   │   │   ├── domain/repositories/       # skill.repository, skill-file.repository
│   │   │   ├── domain/services/           # skill, skill-group, skill-filesystem,
│   │   │   │                              # skill-cli, skill-script, skill-file-sync
│   │   │   ├── inbound/                   # dtos (skill + group), routers (2 routers)
│   │   │   └── outbound/adapters/         # directory.scanner, frontmatter.parser, registry
│   │   │
│   │   ├── steps/                          # Agency workflow steps
│   │   │   ├── domain/entities/           # step.entity
│   │   │   ├── domain/repositories/       # step.repository
│   │   │   ├── domain/events/             # step-lifecycle.event
│   │   │   ├── domain/services/           # step.service
│   │   │   └── inbound/                   # dtos, routers
│   │   │
│   │   ├── tasks/                          # Task execution engine
│   │   │   ├── domain/entities/           # task.entity
│   │   │   ├── domain/repositories/       # task.repository
│   │   │   ├── domain/listeners/          # step-lifecycle.listener
│   │   │   ├── domain/services/           # task-dependency, task-execution,
│   │   │   │                              # task-stream, task-progress-chunk.mapper
│   │   │   └── inbound/                   # dtos, routers (with subscriptions)
│   │   │
│   │   ├── terminal/                       # Terminal emulation
│   │   │   ├── domain/services/           # terminal.service
│   │   │   ├── domain/types/              # terminal.types
│   │   │   └── inbound/
│   │   │       ├── dtos/                  # terminal.dtos
│   │   │       ├── routers/               # terminal.router (with subscription)
│   │   │       └── gateways/              # terminal.gateway (WebSocket)
│   │   │
│   │   ├── tools/                          # Tool registry & execution
│   │   │   ├── domain/entities/           # tool, tool-group entities
│   │   │   ├── domain/services/           # tool, tool-group, tool-discovery,
│   │   │   │                              # workspace-tool-dispatcher
│   │   │   ├── inbound/                   # dtos (tool + group), routers (2 routers)
│   │   │   ├── outbound/adapters/         # tool.adapter
│   │   │   ├── outbound/ports/            # tool.registry
│   │   │   ├── outbound/seed/             # Seeds for all built-in tools:
│   │   │   │   ├── tools/
│   │   │   │   │   ├── ai-specific-tools/ # subagent.tools
│   │   │   │   │   ├── file-system-tools/ # dir, file-read, file-write, file-ops
│   │   │   │   │   ├── general-tools/     # http, json, math
│   │   │   │   │   ├── git-tools/         # core, branch, tag, remote, stash
│   │   │   │   │   └── lilka-workspace-tools/ # 9 providers for workspace entities
│   │   │   │   ├── tool.seed.ts
│   │   │   │   ├── tool-groups.seed.ts
│   │   │   │   └── workspace-tools-permissions.seed.ts
│   │   │   └── workspace-tools.module.ts  # Workspace tool provider module
│   │   │
│   │   ├── triggers/                       # Event-based triggers
│   │   │   ├── domain/                    # entity, mapper, service
│   │   │   ├── inbound/                   # dtos, routers
│   │   │   └── outbound/adapters/         # trigger-watcher.adapter
│   │   │
│   │   ├── user-profile/                   # User account management
│   │   │   ├── domain/                    # entity, service
│   │   │   └── inbound/                   # dtos, routers
│   │   │
│   │   └── user-settings/                  # User preferences
│   │       ├── domain/entities/           # user-settings, model-preference entities
│   │       ├── domain/services/           # user-settings.service
│   │       ├── inbound/                   # dtos, routers
│   │       └── outbound/seed/             # model-preference.seed, model-purpose.enum
│   │
│   ├── marketplace/                        # Marketplace server (separate NestJS app, port 3001)
│   │   ├── main.ts                        # Marketplace bootstrap
│   │   ├── app.module.ts                  # Marketplace root module
│   │   ├── auth/                          # marketplace-trpc.context
│   │   ├── listings/                      # Marketplace listings (entity, service, dto, router)
│   │   ├── packages/                      # Package import/export
│   │   │   ├── domain/mappers/            # agency, agent, skill package mappers
│   │   │   ├── domain/services/           # export, import, validator services
│   │   │   ├── domain/types/              # package.types
│   │   │   └── inbound/                   # dtos, routers
│   │   └── users/                         # Marketplace user accounts
│   │
│   ├── marketplace-client/                 # Marketplace integration (imported by main app)
│   │   ├── marketplace-client.module.ts
│   │   ├── domain/services/               # marketplace-client.service
│   │   └── inbound/                       # dtos, routers (browse, create, publish, download)
│   │
│   └── shared/                             # Shared server utilities
│       ├── common/
│       │   ├── enums/                     # Modality, ModelType, ProviderName
│       │   ├── helpers/                   # HelpersModule, http.port
│       │   ├── utils/                     # bash, file, git, http, provider-classifier, string
│       │   └── embeds/                    # generation-config.embed (TypeORM embedded)
│       └── schemas/                       # Zod schemas (marketplace, packages)
│
└── middleware/
    ├── auth/
    │   └── auth.guard.ts                  # JWT/Auth0 guard (jose JWKS verification)
    ├── filters/
    │   └── general-exception.filter.ts    # Global error handler
    └── trpc/
        └── server.ts                      # Auto-generated tRPC router (DO NOT EDIT)

test/
├── lilka/
│   ├── unit/
│   │   ├── client/                        # 25+ component & hook tests
│   │   │   ├── components/                # Atoms, molecules, organisms, templates
│   │   │   ├── modes/                     # Mode-specific tests
│   │   │   ├── hooks/                     # Hook tests
│   │   │   └── utils/                     # Utility function tests
│   │   └── server/                        # 35+ backend tests
│   │       ├── common/                    # Enum, helper, utility tests
│   │       └── modules/                   # Domain module tests (domain/, inbound/, outbound/)
│   ├── integration/                       # 21+ module integration tests
│   └── e2e/                               # End-to-end tests
│   └── bunfig.toml                        # Bun test config
├── marketplace/
│   ├── unit/                              # Marketplace module tests
│   ├── integration/
│   └── bunfig.toml
└── utils/                                 # Shared test utilities
```

## Architecture Patterns

### Server: Hexagonal Architecture per Module

Each server domain module follows a ports & adapters structure:

```
module/
├── [module].module.ts          # NestJS module definition
├── domain/                     # Business logic (pure, no framework deps)
│   ├── entities/               # TypeORM entities (database models)
│   ├── services/               # Business services
│   ├── repositories/           # Data access (when needed beyond TypeORM)
│   ├── mappers/                # Entity ↔ DTO transformation
│   ├── contracts/              # Interfaces for ports
│   ├── listeners/              # Event listeners
│   ├── events/                 # Event definitions
│   ├── helpers/                # Domain helpers
│   └── types/                  # Domain types
├── inbound/                    # Request handling (driving adapters)
│   ├── routers/                # tRPC routers (decorated with @Router, @Query, @Mutation)
│   ├── dtos/                   # Request/response schemas (Zod)
│   └── gateways/               # WebSocket gateways (terminal)
└── outbound/                   # External integrations (driven adapters)
    ├── adapters/               # External service implementations
    ├── ports/                  # Port interfaces
    ├── seed/                   # Database seeding data
    └── constants/              # External constants
```

**Compliance varies by module:**
- **Fully compliant**: messages, tools, skills, tasks (full domain/inbound/outbound with contracts/ports)
- **Partially compliant**: agents, models, providers, steps, triggers, mcp, user-settings (have seed but not full ports/adapters)
- **Minimal**: agencies, commands, filesystem, user-profile (domain + inbound only)

### Client: Atomic Design + Mode Architecture

Components follow a two-layer organization:

1. **Shared components** (`components/`): atoms → molecules → shell
   - Used across all modes
   - Shell provides the application frame (AppShell + ModeSwitcher)

2. **Mode-specific components** (`modes/[mode]/components/`): atoms → molecules → organisms → templates → pages
   - Each mode has its own full Atomic Design hierarchy
   - Cowork mode is the most complex with 20+ organisms
   - Code mode has a full IDE component tree

### State Management: Nested Context Providers

The App.tsx wraps content in a provider stack:
```
TRPCProvider → AuthProvider → AppModeProvider → ProjectProvider → EditorProvider → TerminalProvider → WorkspaceProvider → AppShell
```

Mode-specific contexts exist within their respective mode views.

### Communication

- **Client ↔ Server**: Exclusively via tRPC (HTTP + HTTP subscriptions)
- **Terminal I/O**: WebSocket gateway (Fastify plugin)
- **LSP**: tRPC subscription for real-time language server events
- **AI Streaming**: tRPC subscription with chunk-based handlers
- **Inter-module events**: NestJS EventEmitter (step lifecycle → task execution)

### tRPC Router Generation

The file at `src/middleware/trpc/server.ts` is auto-generated by nestjs-trpc — run `bun run trpc:generate` after changing router definitions. It contains 21 routers:
agencyRouter, agentRouter, commandRouter, filesystemRouter, lspRouter, marketplaceClientRouter, mcpRouter, messageRouter, modelRouter, packageRouter, providerRouter, skillGroupRouter, skillRouter, stepRouter, tasksRouter, terminalRouter, toolGroupRouter, toolRouter, triggerRouter, userProfileRouter, userSettingsRouter.

### Key Modules by Complexity

| Module | Entities | Services | Routers | Special Features |
|--------|----------|----------|---------|-----------------|
| messages | 1 | 4 | 1 | Subscriptions, 6 chunk handlers, subagent executor |
| tools | 2 | 4 | 2 | Registry, discovery, 9 workspace providers, 14 tool seeds |
| skills | 3 | 6 | 2 | Repositories, filesystem scanner, frontmatter parser |
| tasks | 1 | 4 | 1 | Subscriptions, event listeners, dependency resolution |
| agents | 2 | 2 | 1 | Tool permissions, seed data |
| terminal | 0 | 1 | 1 | WebSocket gateway, PTY, subscriptions |
| lsp | 0 | 1 | 1 | Subscriptions, session management |

## File Statistics

| Area | Files |
|------|-------|
| Client components (all modes) | ~160 TSX |
| Client hooks | ~38 |
| Server module files | ~150 TS |
| Tool seed files | ~22 |
| CSS files | ~74 |
| Test files | ~80+ |
| **Total TypeScript/TSX** | **~460** |
