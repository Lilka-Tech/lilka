# Tools

## Purpose
Manages tool definitions, groups, discovery, and validation (git, HTTP, bash) for exposing capabilities to AI agents and the LLM workspace.

## Responsibilities
- Define and categorize available tools
- Discover tools dynamically and expose them to agents
- Validate tool inputs before execution (git commands, HTTP requests, bash commands)
- Manage tool groups for organization
- Seed default tool catalog on first run
- Maintain the workspace tool registry for LLM exposure

## Domain Rules
- Tools are grouped by category (git, http, bash, filesystem)
- All tool calls are validated against schemas before execution
- Workspace tools are exposed to the LLM as callable functions
- Tool permissions are enforced at the agent level
- Git operations validate file paths and branch names
- HTTP operations validate URLs and truncate large responses

## User Stories
- As a user, I want my agent to interact with git repositories safely
- As a user, I want my agent to make HTTP requests to external APIs
- As a user, I want to discover what tools are available for my agent
