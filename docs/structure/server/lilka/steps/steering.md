# Steps

## Dependencies
<!-- Modules this module consumes via contract -->
- EventsModule (via EventPublisherContract)

## Dependents
<!-- Modules that consume this module -->
- AgenciesModule (via StepContract)
- TasksModule (indirectly through Agency)
- PackagesModule
- WorkspaceToolsModule

## Contracts Exposed
<!-- Abstract classes this module exports for others to use -->
- StepServiceContract

## Contracts Consumed
<!-- Abstract classes this module imports from others -->
- EventPublisherContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Steps -->|EventPublisherContract| Events
  Agencies -->|StepContract| Steps
  WorkspaceTools -->|StepContract| Steps
  Packages --> Steps
```
