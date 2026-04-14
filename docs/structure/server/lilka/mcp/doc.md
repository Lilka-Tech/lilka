# mcp

## Dependencies
(nenhuma)

## Dependents
- `tools` (registry consome MCP tools)

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `mcp.entity.ts`

Services:
- `mcp.service.ts`
- `mcp.registry.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
(SDK MCP consumido diretamente — TBD: mover para adapter)

## Dependency Diagram

```mermaid
graph LR
  M["mcp"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
