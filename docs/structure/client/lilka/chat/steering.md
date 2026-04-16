# Chat

## Components
- `ChatPage.tsx` — feature entry point

## Shared Components Used
- ChatMessage (with ToolCallBlock, ThinkingBlock, SubagentBlock, CodeBlock, CopyButton)
- ChatInput
- ToolApproval
- Button, Avatar, Badge

## Hooks
- Chat message subscription hook (tRPC subscription)
- Message sending hook (tRPC mutation)

## Contexts
- Auth context
- tRPC client context

## tRPC Queries/Mutations
- `trpc.messages.sendMessage` — send message and get response
- `trpc.messages.streamMessage` — subscription for streaming response

## Feature Diagram
```mermaid
graph TD
  ChatPage --> ChatInput
  ChatPage --> ChatMessage
  ChatMessage --> ToolCallBlock
  ChatMessage --> ThinkingBlock
  ChatMessage --> SubagentBlock
  ChatMessage --> CodeBlock
  ChatPage --> ToolApproval
  ChatInput --> trpc.messages.sendMessage
  ChatPage -.subscription.-> trpc.messages.streamMessage
```
