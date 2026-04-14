# messages

## Dependencies
- `agents`, `tools`, `models`, `providers`

## Dependents
- `tasks` (execução)
- Frontend chat feature

## Contracts Exposed
- `MessageMapperContract` (abstract class)

## Contracts Consumed
- AiPort (compartilhada)

## Layers

### Domain
Entities:
- `message.entity.ts`

Services:
- `message.service.ts`
- `message-history.service.ts`
- `subagent-executor.service.ts`
- `tool-approval.service.ts`
- `tool-set-builder.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `adapters/`, `ports/`, `constants/`, `types/` (integração com LLM)

## Dependency Diagram

```mermaid
graph LR
  M["messages"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
