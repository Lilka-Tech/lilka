# Product: Lilka

Lilka is an AI agent orchestration platform. It lets users create, configure, and run AI agents and multi-agent workflows ("agencies") through a web UI with four distinct operational modes.

## Core Concepts

### Agents
Individual AI agents backed by configurable LLM providers and models. Each agent has:
- A system prompt (definition) and behavioral configuration
- Model selection from 13+ supported providers
- Tool permissions (which built-in and MCP tools the agent can use)
- Skill assignments (reusable prompt templates)
- Command definitions (user-defined executable actions)
- Test interface for interactive agent testing

### Agencies
Multi-agent workflows composed of orchestrated steps. Agencies support:
- **Workflow Builder**: Visual step-based workflow design with connectors
- **Kanban Board**: Task management with columns, dependencies, and progress tracking
- **Direct Chat**: Conversational interface with the agency's orchestrator
- **Execution Panel**: Real-time execution monitoring
- **Subagent Orchestration**: Agents within an agency can spawn subagents dynamically
- **Triggers**: File watchers and event-based triggers that kick off agency workflows
- **Output Writing**: Agencies can write results to a configured output directory

### Skills
Reusable prompt templates and tool configurations:
- Organized in skill groups
- File-based skill definitions with frontmatter parsing
- CLI-executable skills
- Script-based skills
- File synchronization between local filesystem and database
- Installable from marketplace or online sources
- Full IDE for skill editing (SkillIDE with file tree and tabs)

### Tools
Built-in and extensible tool definitions:
- **File System Tools**: dir listing, file read/write, file operations
- **Git Tools**: core, branch, tag, remote, stash operations
- **General Tools**: HTTP requests, JSON manipulation, math
- **AI-Specific Tools**: subagent spawning/execution
- **Lilka Workspace Tools**: 9 providers giving agents access to agencies, agents, commands, MCP servers, skills, steps, tasks, triggers
- **Tool Discovery**: Auto-discovery and registration system
- **Tool Groups**: Logical grouping with permissions
- **MCP Integration**: Model Context Protocol servers for external tool capabilities

### MCP (Model Context Protocol)
Server management for extending agent capabilities:
- CRUD for MCP server configurations
- Registry for active MCP server instances
- Integration with the tool system for agent access

### Marketplace
A separate service for publishing and discovering shared agent packages:
- Listings with browsing and search
- Package import/export for agents, skills, and agencies
- Seller profiles and user accounts
- Package validation before import
- Integrated in the Management mode UI

### Commands
User-defined actions that agents can execute:
- Per-agent command definitions
- Command execution with real-time output
- Command palette for quick access (cowork mode)

### Triggers
Event-based automation:
- File system watchers (trigger-watcher adapter)
- Configurable per agency
- Trigger folder monitoring

### Tasks
Project and task management:
- Kanban-style task boards per agency
- Task dependencies and ordering
- Event-driven execution with step lifecycle listeners
- Real-time progress streaming via tRPC subscriptions
- Task detail modals with helper utilities

## Application Modes

The platform operates in four distinct modes, selectable via the ModeSwitcher:

### 1. Code Mode
Full IDE-like experience with:
- Monaco Editor with multi-file tabs
- File Explorer with project tree
- Search panel with project-wide search
- LSP (Language Server Protocol) integration
- Integrated terminal (PTY-based via WebSocket)
- Agent picker and chat panel in right sidebar
- Activity bar navigation
- Keyboard shortcuts and keybindings
- Status bar with indicators

### 2. Chat Mode
Simple conversational interface:
- Direct chat with selected agent
- Streaming AI responses
- File attachment support

### 3. Cowork Mode
Full collaborative workspace (most feature-rich mode):
- Dashboard views for agents, agencies, skills, commands, triggers, tasks
- Detail pages for agent configuration, agency management
- Workflow Builder for visual agency step design
- Kanban Board for task management
- Chat threads with agent history sidebar
- File browser and code editor
- Settings balloon (providers, models, MCP, general)
- Command palette overlay
- History panel
- Quick view modals
- User profile page

### 4. Management Mode
Settings and marketplace:
- Marketplace dashboard for browsing/installing packages
- Application settings page

## LLM Provider Support

13+ providers via the Vercel AI SDK:
OpenAI, Anthropic, Google, Groq, Mistral, Cohere, Replicate, Together AI, Ollama, OpenRouter, HuggingFace, and others configurable through the providers system.

## AI Streaming Architecture

Messages use a chunk-based streaming system with specialized handlers:
- **Text Delta**: Incremental text streaming
- **Reasoning**: Extended thinking/reasoning blocks
- **Tool Calls**: Tool invocation with arguments and results
- **Subagent Events**: Subagent spawning, progress, and completion
- **Step Events**: Workflow step lifecycle events
- **Passthrough**: Other provider-specific events

The client tracks streaming state via `useStreamEventHandler` which manages `MessagePart` union types (reasoning | tool-call | text | subagents).

## Data Persistence

- SQLite database at `~/.lilka/lilka.db`
- TypeORM with auto-sync and auto-loaded entities
- 50+ entities across all domain modules
- Seed data for providers, models, tools, and tool groups
