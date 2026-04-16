# Skills

## Dependencies
- EventsModule (EventPublisherContract)

## Dependents
- AgentsModule
- WorkspaceToolsModule
- PackagesModule
- MessagesModule

## Contracts Exposed
- SkillServiceContract
- SkillExecutionContract

## Contracts Consumed
- EventPublisherContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Skills -->|EventPublisherContract| Events
  Agents -->|SkillContract| Skills
  WorkspaceTools -->|SkillContract| Skills
  Packages -->|SkillContract| Skills
  Messages -->|SkillContract| Skills
```
