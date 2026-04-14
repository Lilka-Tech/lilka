# packages

## Dependencies
- `agents`, `agencies`, `skills`

## Dependents
- Marketplace (listings consome pacotes exportados)

## Contracts Exposed
- `AgentPackageMapper`, `AgencyPackageMapper`, `SkillPackageMapper` (abstract classes)

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
(pacotes não são persistidos — são artefatos de serialização)

Services:
- `package-export.service.ts`
- `package-import.service.ts`
- `package-validator.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
(nenhum adapter externo)

## Dependency Diagram

```mermaid
graph LR
  M["packages"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
