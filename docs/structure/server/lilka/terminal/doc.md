# terminal

## Dependencies
(nenhuma)

## Dependents
- Frontend code feature

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
(sessões em memória, não persistidas)

Services:
- `terminal.service.ts`

### Inbound
- `dtos/`
- `routers/`
- `gateways/` (WebSocket)

### Outbound
(PTY via node-pty — TBD: encapsular)

## Dependency Diagram

```mermaid
graph LR
  M["terminal"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
