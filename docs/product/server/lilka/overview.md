# Lilka Server

## Purpose
AI-powered development platform that enables users to create, manage, and execute AI agents, agencies, skills, tools, and workflows.

## Target Users
Developers and technical users who want to orchestrate AI-assisted coding, task automation, and workflow management.

## Key Features
- AI Agent creation and configuration with tool permissions
- Agency workflow orchestration (multi-agent collaboration with visual builder)
- Skill management (file-based AI capabilities with bash execution)
- Tool discovery, validation, and execution (git, http, bash)
- Task management with dependency resolution and streaming progress
- MCP (Model Context Protocol) server integration
- Trigger-based automation (cron schedules, file watchers)
- Package import/export for all entity types
- Terminal integration for real-time process management
- Real-time message streaming with tool approval workflows

## Module Index

| Module | Purpose |
|--------|---------|
| agencies | AI workflow orchestrators with multi-step visual pipelines |
| agents | AI agent definitions with model, skill, and tool permissions |
| appearance | Visual appearance management: color themes, icon themes, marketplace catalog, extension installation |
| attachments | Uploaded files used by chat and multimodal prompts |
| billing | Stripe checkout, cancellation, webhook sync, and plan state |
| commands | Reusable command definitions for AI workflows |
| conversations | Persisted chat threads, share links, and multimodal message history |
| cowork | AI-assisted filesystem classification, smart folders, and duplicate checks |
| filesystem | File system operations with MIME validation |
| mcp | Model Context Protocol server management |
| messages | Core AI message handling, subagent execution, and tool approval |
| models | AI model definitions, capabilities, and provider mappings |
| packages | Import/export for all domain entities |
| providers | AI model provider management (OpenAI, Anthropic, etc.) |
| skills | File-based AI skill definitions with bash scripts |
| steps | Atomic execution units within agencies |
| tasks | Task execution with dependencies, streaming, and events |
| terminal | Terminal/shell process lifecycle management |
| tools | Tool definitions, discovery, validation, and workspace registry |
| triggers | Cron/watcher automation for scheduled task execution |
| user-profile | User profile data management |
| user-settings | User settings and AI model preferences |
