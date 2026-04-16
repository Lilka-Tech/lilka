# Agents

## Dependencies
- ModelsModule
- SkillsModule
- ToolsModule

## Dependents
- MessagesModule
- WorkspaceToolsModule
- PackagesModule

## Contracts Exposed
- AgentServiceContract

## Contracts Consumed
- ModelServiceContract
- SkillServiceContract
- ToolServiceContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Agents --> Models
  Agents --> Skills
  Agents --> Tools
  Messages -->|AgentContract| Agents
  WorkspaceTools -->|AgentContract| Agents
  Packages -->|AgentContract| Agents
```
