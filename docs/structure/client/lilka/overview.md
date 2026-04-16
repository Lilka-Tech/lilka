# Lilka Client

## Feature Map

| Feature | Purpose |
|---------|---------|
| chat | AI conversation interface |
| code | Code editor and IDE |
| cowork | Entity management workspace |
| management | Settings and marketplace |

## Shared Components
- **atoms**: SearchableSelect, LoginButton, CollapsibleBlock, Avatar, Badge, Button, FileAttachmentChip, Icon, Input, Select, Toggle, Typography
- **molecules**: ToolApproval, ChatMessage (with ToolCallBlock, ThinkingBlock, SubagentBlock, CopyButton, CodeBlock), ChatInput, Card, ConfirmDialog, EmptyState, FormField, Toast
- **shell**: ModeSwitcher (switches between chat/code/cowork modes), AppShell (main layout)

## Global Contexts
- Auth context (Auth0 session management)
- tRPC client context
- Workspace context (cowork feature)

## Provider Stack
```mermaid
graph TD
  App --> AuthProvider
  App --> TRPCProvider
  App --> AppShell
  AppShell --> ModeSwitcher
  ModeSwitcher --> Chat
  ModeSwitcher --> Code
  ModeSwitcher --> Cowork
  ModeSwitcher --> Management
```

## Feature Diagram
```mermaid
graph TD
  App --> AuthProvider
  AuthProvider --> AppShell
  AppShell --> ModeSwitcher
  ModeSwitcher --> ChatPage
  ModeSwitcher --> CodePage
  ModeSwitcher --> CoworkPage
  ModeSwitcher --> ManagementPage
```
