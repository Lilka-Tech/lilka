# Tools

## Dependencies
- None

## Dependents
- MessagesModule
- AgentsModule
- McpModule
- WorkspaceToolsModule
- PackagesModule

## Contracts Exposed
- ToolServiceContract
- ToolRegistryContract
- ToolDiscoveryService

## Contracts Consumed
- None

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Messages -->|ToolDiscoveryContract| Tools
  Agents -->|ToolContract| Tools
  Mcp -->|ToolContract| Tools
  WorkspaceTools -->|ToolContract| Tools
  Packages -->|ToolContract| Tools
```
