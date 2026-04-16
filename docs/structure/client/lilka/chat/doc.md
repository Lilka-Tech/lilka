# chat

## Components
- `ChatPage.tsx` (entry)
- TBD: organisms/molecules internos ainda não extraídos

## Shared Components Used
- `@client/lilka/components/*` (atoms, molecules compartilhados)

## Hooks
TBD: ainda usa hooks globais

## Contexts
TBD

## tRPC Queries/Mutations
- `trpc.messages.*`
- `trpc.agents.list`
- `trpc.tasks.*`

## Feature Diagram

```mermaid
graph TD
  ChatPage --> MessageList
  ChatPage --> Composer
  MessageList --> trpc.messages.list
  Composer --> trpc.messages.send
```
