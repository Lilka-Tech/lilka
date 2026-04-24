# chat

## Components
- `ChatPage.tsx` — entry (sidebar + active pane)
- `components/ChatSidebar/` — conversation list grouped by date + new-chat picker
- `components/MessagesList/` — renders thread messages and the streaming ghost assistant
- `components/ChatComposer/` — textarea + attach button + send (⌘↵)
- `SharedConversationPage.tsx` — read-only share snapshot with pagination and fork action

## Shared Components Used
- Atoms: `Button`, `Icon`, `Chip`
- Molecules: `UserMsg`, `AgentMsg`, `MessageContent`, `AgencyFlowInline`, `ConvItem`, `AgentAgencyPicker`, `BlinkDots`

## Hooks
- `useConversations` (global `hooks/`) — list + CRUD mutations with tRPC invalidation
- `useConversationStream` (global `hooks/`) — combines persisted messages with live `messageRouter.stream` subscription, then persists the final assistant reply

## Contexts
Consumes `AppModeContext`; no feature-local context.

## tRPC Queries/Mutations
- `conversationRouter.queryConversations`, `queryConversationById`, `createConversation`, `updateConversation`, `deleteConversation`, `appendMessage`
- `conversationRouter.resolveShareLink`, `forkFromShare`
- `attachmentRouter.uploadAttachment`
- `messageRouter.stream` (subscription)
- `agentRouter.queryAgents`, `agencyRouter.queryAgencies` (for the picker)
- `agencyRouter.queryAgencyById` + `stepRouter.queryStepsByAgency` (for `AgencyFlowInline`)

## Feature Diagram

```mermaid
graph TD
  ChatPage --> ChatSidebar
  ChatPage --> MessagesList
  ChatPage --> ChatComposer
  ChatPage --> SharedConversationPage
  ChatSidebar --> ConvItem
  ChatSidebar --> AgentAgencyPicker
  ChatSidebar --> useConversations
  MessagesList --> UserMsg
  MessagesList --> AgentMsg
  UserMsg --> MessageContent
  MessagesList --> AgencyFlowInline
  ChatComposer --> trpc.attachmentRouter.uploadAttachment
  SharedConversationPage --> trpc.conversationRouter.resolveShareLink
  SharedConversationPage --> trpc.conversationRouter.forkFromShare
  useConversations --> trpc.conversationRouter
  MessagesList --> useConversationStream
  useConversationStream --> trpc.messageRouter.stream
  useConversationStream --> trpc.conversationRouter.appendMessage
```
