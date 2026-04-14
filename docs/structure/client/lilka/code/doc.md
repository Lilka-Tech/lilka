# code

## Components
- `CodeView.tsx`
- `components/` (atoms/molecules/organisms/templates/pages)
- `contexts/` (workspace state)
- `hooks/`
- `constants/`

## Shared Components Used
- `@client/lilka/components/*`

## Hooks
- Hooks locais em `hooks/` (file tree, editor, terminal)

## Contexts
- Contextos locais em `contexts/`

## tRPC Queries/Mutations
- `trpc.filesystem.*`
- `trpc.terminal.*` (+ WebSocket)
- `trpc.messages.*`

## Feature Diagram

```mermaid
graph TD
  CodeView --> FileTree
  CodeView --> Editor
  CodeView --> Terminal
  FileTree --> trpc.filesystem.list
  Editor --> trpc.filesystem.read
  Terminal --> ws.terminal
```
