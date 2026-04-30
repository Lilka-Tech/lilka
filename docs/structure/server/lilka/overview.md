# Lilka Server

## Purpose
AI-powered development platform backend. See product overview for business details.

## Module Map

| Module | Purpose |
|--------|---------|
| agencies | Workflow orchestrators |
| agents | AI agent definitions |
| appearance | Visual appearance: themes, icons, marketplace catalog |
| attachments | Upload metadata and local attachment bytes |
| billing | Stripe-backed subscription lifecycle |
| commands | Reusable commands |
| conversations | Conversation persistence, sharing, and streaming orchestration |
| cowork | Scout file classification and organization helpers |
| filesystem | File operations |
| mcp | MCP server management |
| messages | AI message orchestration |
| models | Model definitions |
| packages | Import/export |
| providers | AI provider management |
| skills | AI skill definitions |
| steps | Atomic execution units |
| tasks | Task execution |
| terminal | Terminal management |
| tools | Tool definitions |
| triggers | Automation triggers |
| user-profile | User profiles |
| user-settings | User settings |

## Cross-Module Dependencies

```mermaid
graph TD
  Messages --> UserSettings
  Messages --> Tools
  Messages --> Agents
  Messages --> Commands
  Messages --> Tasks
  Conversations --> Attachments
  Conversations --> Messages
  Conversations --> Tasks
  Billing --> UserProfile
  Cowork --> Filesystem
  Cowork --> UserProfile
  Cowork --> AiPort
  Tasks --> Messages
  Tasks --> Agency
  Triggers --> Tasks
  Agency --> Steps
  Agents --> Models
  Agents --> Skills
  Agents --> Tools
  MarketplaceProxy --> Appearance
  Mcp --> Tools
  Providers --> Models
  WorkspaceTools --> Tools
  WorkspaceTools --> Agency
  WorkspaceTools --> Agents
  WorkspaceTools --> Steps
  WorkspaceTools --> Commands
  WorkspaceTools --> Skills
  WorkspaceTools --> Mcp
  WorkspaceTools --> Triggers
  WorkspaceTools --> Tasks
```

## Shared Infrastructure Used
- EventsModule — event-driven communication across most modules
- EnvModule — environment configuration
- HttpModule — HTTP client via ports
- LoggerModule — pino structured logging
- TypeORM with SQLite (~/.lilka/lilka.db)
- tRPC for all API communication
