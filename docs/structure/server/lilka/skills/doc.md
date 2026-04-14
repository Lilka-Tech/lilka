# skills

## Dependencies
- `filesystem`

## Dependents
- `agents`, `packages`, `tools`

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `skill.entity.ts`
- `skill-file.entity.ts`
- `skill-group.entity.ts`

Services:
- `skill.service.ts`
- `skill-cli.service.ts`
- `skill-filesystem.service.ts`
- `skill-file-sync.service.ts`
- `skill-script.service.ts`
- `skill-group.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `adapters/` (bash executor)

## Dependency Diagram

```mermaid
graph LR
  M["skills"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
