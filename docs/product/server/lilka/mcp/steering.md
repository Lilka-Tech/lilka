# MCP (Model Context Protocol)

## Purpose
Manages external MCP server connections that extend AI capabilities with custom tools and context providers.

## Responsibilities
- Register and configure external MCP servers
- Manage server lifecycle (connect, disconnect, restart)
- Invoke tools provided by connected MCP servers
- Track connection status and health of MCP servers
- Expose MCP tools to agents and the workspace

## Domain Rules
- MCP servers must pass health checks before their tools become available
- Servers can be connected and disconnected dynamically without restarting the app
- Tool invocation failures from MCP servers are reported to the user
- MCP server configurations persist across app restarts

## User Stories
- As a user, I want to connect external MCP servers to extend my agent's capabilities
- As a user, I want to see which MCP servers are connected and healthy
- As a user, I want MCP tools to appear alongside native tools in my agent
