# agents

## Dependencies
- `tools` (permissões)
- `agencies` (agrupamento)

## Dependents
- `tasks`, `messages`, `packages`

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `agent.entity.ts`
- `agent-tool-permission.entity.ts`

Services:
- `agent.service.ts`
- `agent-relations.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `seed/` (agente default)

## Dependency Diagram

```mermaid
graph LR
  M["agents"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
