# chat

## Components
- `ChatView.tsx` (entry)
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
  ChatView --> MessageList
  ChatView --> Composer
  MessageList --> trpc.messages.list
  Composer --> trpc.messages.send
```
