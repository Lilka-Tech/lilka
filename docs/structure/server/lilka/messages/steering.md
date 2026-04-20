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
- GenerateStreamUseCase
- UpdateMessageUseCase
- GetMessagesByTaskUseCase
- SubagentExecutorContract
- ToolApprovalService

## Contracts Consumed
- UserSettingsContract
- ToolDiscoveryContract
- AgentContract
- CommandContract
- TaskContract
- AiContract
- ToolSetBuilderContract
- EventPublisherContract

## Dependency Diagram

```mermaid
graph LR
  Messages --> UserSettings
  Messages --> Tools
  Messages --> Agents
  Messages --> Commands
  Messages --> Tasks
  Tasks -->|MessageContract| Messages
```
