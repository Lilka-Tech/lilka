# Tasks

## Dependencies
- MessagesModule
- AgencyModule (AgencyContract)
- EventsModule (EventPublisherContract)

## Dependents
- TriggersModule
- MessagesModule
- WorkspaceToolsModule

## Contracts Exposed
- TaskServiceContract
- TaskStreamService
- TaskExecutionService

## Contracts Consumed
- MessageServiceContract
- AgencyServiceContract
- EventPublisherContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Tasks --> Messages
  Tasks -->|AgencyContract| Agencies
  Tasks -->|EventPublisherContract| Events
  Triggers -->|TaskExecutionContract| Tasks
  Messages -->|TaskContract| Tasks
  WorkspaceTools -->|TaskContract| Tasks
```
