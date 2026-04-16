# Messages

## Dependencies
- UserSettingsModule
- ToolsModule
- AgentsModule
- CommandsModule
- TasksModule

## Dependents
- TasksModule

## Contracts Exposed
- MessageServiceContract
- SubagentExecutorService
- ToolApprovalService
- StreamTextHelper

## Contracts Consumed
- UserSettingsServiceContract
- ToolServiceContract
- AgentServiceContract
- CommandServiceContract
- TaskServiceContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Messages --> UserSettings
  Messages --> Tools
  Messages --> Agents
  Messages --> Commands
  Messages --> Tasks
  Tasks -->|MessageContract| Messages
```
