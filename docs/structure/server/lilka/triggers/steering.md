# Triggers

## Dependencies
- TasksModule (TaskExecutionContract)
- EventsModule (EventPublisherContract)

## Dependents
- WorkspaceToolsModule

## Contracts Exposed
- TriggerServiceContract

## Contracts Consumed
- TaskExecutionService
- EventPublisherContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Triggers -->|TaskExecutionContract| Tasks
  Triggers -->|EventPublisherContract| Events
  WorkspaceTools -->|TriggerContract| Triggers
```
