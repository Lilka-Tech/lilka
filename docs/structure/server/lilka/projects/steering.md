# Projects

## Dependencies
- AgencyModule
- ConversationsModule
- TypeOrmModule

## Dependents
- Lilka AppModule
- Client project navigation surfaces through tRPC

## Contracts Exposed
- QueryProjectsUseCase
- QueryProjectByIdUseCase
- CreateProjectUseCase
- UpdateProjectUseCase
- DeleteProjectUseCase
- LinkAgencyToProjectUseCase
- UnlinkAgencyFromProjectUseCase
- AddConversationToProjectUseCase
- RemoveConversationFromProjectUseCase

## Contracts Consumed
- AgencyLookupContract
- ConversationProjectContract

## Dependency Diagram

```mermaid
graph LR
  Projects -->|AgencyLookupContract| Agencies
  Projects -->|ConversationProjectContract| Conversations
  Client -->|tRPC projectRouter| Projects
```
