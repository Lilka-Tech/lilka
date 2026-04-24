# user-profile

## Dependencies
- `tasks` — quota mensal agrega usage de tasks
- TypeORM `DataSource` — backfill opcional de ownership em entidades existentes

## Dependents
- `attachments`
- `billing`
- `conversations`
- `cowork`
- `packages` (author metadata)
- `tasks`

## Contracts Exposed
- `UserProfileServiceContract`
- `GetOrCreateUserProfileUseCase`

## Contracts Consumed
TBD

## Layers

### Domain
Entities:
- `user-profile.entity.ts`

Services:
- `user-profile.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
(nenhum)

## Dependency Diagram

```mermaid
graph LR
  UserProfileRouter --> GetOrCreateUserProfileUseCase
  UserProfileRouter --> QueryPlanQuotaUseCase
  QueryPlanQuotaUseCase --> TaskUsageQueryContract
  UserProfileScopeBackfillService --> UserProfileEntity
  UserProfileScopeBackfillService --> TaskEntity
  UserProfileScopeBackfillService --> AttachmentEntity
  UserProfileScopeBackfillService --> ScoutCursorEntity
  Billing --> UserProfileRepository
```
