# chat

## Components
- `ChatPage.tsx` — entry (sidebar + active pane)
- `components/ChatSidebar/` — conversation list grouped by date + new-chat picker
- `components/MessagesList/` — renders thread messages and the streaming ghost assistant
- `components/ChatComposer/` — textarea + attach button + send (⌘↵)

## Shared Components Used
- Atoms: `Button`, `Icon`, `Chip`
- Molecules: `UserMsg`, `AgentMsg`, `AgencyFlowInline`, `ConvItem`, `AgentAgencyPicker`, `BlinkDots`

## Hooks
- `useConversations` (global `hooks/`) — list + CRUD mutations with tRPC invalidation
- `useConversationStream` (global `hooks/`) — combines persisted messages with live `messageRouter.stream` subscription, then persists the final assistant reply

## Contexts
Consumes `AppModeContext`; no feature-local context.

## tRPC Queries/Mutations
- `conversationRouter.queryConversations`, `queryConversationById`, `createConversation`, `updateConversation`, `deleteConversation`, `appendMessage`
- `messageRouter.stream` (subscription)
- `agentRouter.queryAgents`, `agencyRouter.queryAgencies` (for the picker)
- `agencyRouter.queryAgencyById` + `stepRouter.queryStepsByAgency` (for `AgencyFlowInline`)

## Feature Diagram

```mermaid
graph TD
  ChatPage --> ChatSidebar
  ChatPage --> MessagesList
  ChatPage --> ChatComposer
  ChatSidebar --> ConvItem
  ChatSidebar --> AgentAgencyPicker
  ChatSidebar --> useConversations
  MessagesList --> UserMsg
  MessagesList --> AgentMsg
  MessagesList --> AgencyFlowInline
  useConversations --> trpc.conversationRouter
  MessagesList --> useConversationStream
  useConversationStream --> trpc.messageRouter.stream
  useConversationStream --> trpc.conversationRouter.appendMessage
```
