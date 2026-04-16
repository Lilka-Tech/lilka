# Commands

## Dependencies
- EventsModule (EventPublisherContract)

## Dependents
- MessagesModule
- WorkspaceToolsModule
- PackagesModule

## Contracts Exposed
- CommandServiceContract

## Contracts Consumed
- EventPublisherContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Commands -->|EventPublisherContract| Events
  Messages -->|CommandContract| Commands
  WorkspaceTools -->|CommandContract| Commands
  Packages -->|CommandContract| Commands
```
