# conversations

## Dependencies
- `agents` — resolves conversation target agents
- `attachments` — hydrates uploaded files into multimodal message parts
- `messages` — streams direct agent replies
- `tasks` — creates raw/agency tasks and subscribes to agency progress
- `user-profile` — scopes tasks and attachment reads to the current profile

## Dependents
- `client/lilka/features/chat` consumes the router
- `client/lilka/features/cowork` (side chat panel)
- `client/lilka/features/code` (chat panel) — indirectly via `appendMessage` when streaming finishes

## Contracts Exposed
- `AppendMessageUseCase`
- `StreamAssistantReplyUseCase`

## Contracts Consumed
- `AgentLookupContract`
- `AttachmentReaderContract`
- `MessageStreamerContract`
- `TaskOrchestratorContract`
- `UserProfileLookupContract`

## Dependency Diagram

```mermaid
graph LR
  ChatFeature -->|queryConversations/appendMessage| ConversationRouter
  ConversationRouter --> AppendMessageUseCase
  ConversationRouter --> StreamAssistantReplyUseCase
  ConversationRouter --> ResolveShareLinkUseCase
  ConversationRouter --> ForkFromShareUseCase
  ConversationRouter --> QueryConversationsUseCase
  ConversationRouter --> CreateConversationUseCase
  ConversationRouter --> UpdateConversationUseCase
  ConversationRouter --> DeleteConversationUseCase
  StreamAssistantReplyUseCase --> AttachmentReaderContract
  StreamAssistantReplyUseCase --> MessageStreamerContract
  StreamAssistantReplyUseCase --> TaskOrchestratorContract
  StreamAssistantReplyUseCase --> UserProfileLookupContract
  AppendMessageUseCase --> ConversationRepository
  ForkFromShareUseCase --> ConversationShareRepository
  ConversationRepository --> ConversationEntity
```
