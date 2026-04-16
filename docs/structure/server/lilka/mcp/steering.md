# MCP

## Dependencies
- ToolsModule
- EventsModule (EventPublisherContract)

## Dependents
- WorkspaceToolsModule
- MessagesModule

## Contracts Exposed
- McpServiceContract
- McpRegistry

## Contracts Consumed
- ToolServiceContract
- EventPublisherContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Mcp --> Tools
  Mcp -->|EventPublisherContract| Events
  WorkspaceTools -->|McpContract| Mcp
  Messages -->|McpContract| Mcp
```
