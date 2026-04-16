# Agencies

## Dependencies
- StepsModule (StepContract)

## Dependents
- TasksModule
- MessagesModule
- WorkspaceToolsModule

## Contracts Exposed
- AgencyServiceContract

## Contracts Consumed
- StepContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Agencies -->|StepContract| Steps
  Tasks -->|AgencyContract| Agencies
  Messages -->|AgencyContract| Agencies
  WorkspaceTools -->|AgencyContract| Agencies
```
