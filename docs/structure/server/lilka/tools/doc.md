# tools

## Dependencies
- `mcp` (MCP tools)
- `filesystem`

## Dependents
- `agents`, `messages`

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `tool.entity.ts`
- `tool-group.entity.ts`

Services:
- `tool.service.ts`
- `tool-group.service.ts`
- `tool-discovery.service.ts`
- `workspace-tool-dispatcher.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `adapters/` (bash, http, file, etc.)
- `ports/` (registry)
- `seed/`

## Dependency Diagram

```mermaid
graph LR
  M["tools"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
