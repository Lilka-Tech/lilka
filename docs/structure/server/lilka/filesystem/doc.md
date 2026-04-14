# filesystem

## Dependencies
(nenhuma)

## Dependents
- `skills` (sync de arquivos)
- `tools` (file ops)
- Frontend (code feature)

## Contracts Exposed
TBD

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
(nenhuma entidade persistida)

Services:
- `filesystem.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
(acesso direto a fs — TBD: encapsular via FsPort compartilhada)

## Dependency Diagram

```mermaid
graph LR
  M["filesystem"] --> Domain[domain]
  Domain --> Entities[entities]
  Domain --> Services[services]
  Inbound[inbound] --> Domain
  Domain --> Outbound[outbound]
```
