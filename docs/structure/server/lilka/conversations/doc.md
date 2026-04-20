# conversations

## Dependencies
None (leaf module).

## Dependents
- `client/lilka/features/chat` consumes the router
- `client/lilka/features/cowork` (side chat panel)
- `client/lilka/features/code` (chat panel) — indirectly via `appendMessage` when streaming finishes

## Contracts Exposed
- `AppendMessageUseCase` (exported for future modules that want to persist messages end-to-end)

## Contracts Consumed
None.

## Dependency Diagram

```mermaid
graph LR
  ChatFeature -->|queryConversations/appendMessage| ConversationRouter
  ConversationRouter --> AppendMessageUseCase
  ConversationRouter --> QueryConversationsUseCase
  ConversationRouter --> CreateConversationUseCase
  ConversationRouter --> UpdateConversationUseCase
  ConversationRouter --> DeleteConversationUseCase
  AppendMessageUseCase --> ConversationRepository
  ConversationRepository --> ConversationEntity
```
