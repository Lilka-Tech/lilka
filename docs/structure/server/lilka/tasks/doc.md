# tasks

## Dependencies
- `agencies` — agency task execution graph
- `messages` — step/direct message streaming
- `user-profile` — profile-scoped usage aggregation

## Dependents
- `conversations`
- `triggers`
- frontend execution and agent usage panels

## Contracts Exposed
- `TaskServiceContract`
- `TaskProgressSerializerContract`
- `TaskStreamService`

## Contracts Consumed
- `AgencyContract`
- `MessageContract`
- `EventPublisherContract`

## Layers

### Domain
Entities:
- `task.entity.ts`

Services:
- `task-execution.service.ts`
- `task-dependency.service.ts`
- `task-stream.service.ts`

### Inbound
- `dtos/`
- `routers/`

### Outbound
- `adapters/` (task adapter)

## Dependency Diagram

```mermaid
graph LR
  TaskRouter --> QueryAgentUsageUseCase
  TaskRouter --> ExecuteTaskUseCase
  ExecuteTaskUseCase --> MessageContract
  ExecuteTaskUseCase --> AgencyContract
  ExecuteTaskUseCase --> TaskRepository
  QueryAgentUsageUseCase --> TaskRepository
  QueryAgentUsageUseCase --> UserProfileEntity
  MessageContract -.implemented by.-> MessageAdapter
  AgencyContract -.implemented by.-> AgencyAdapter
```
