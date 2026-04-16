# Code

## Components
- `CodePage.tsx` — feature entry point
- **templates**: IDELayout
- **pages**: Workspace
- **organisms**: EditorArea (with TabBar), LeftSidebar (with FileExplorer, SearchPanel), RightSidebar (with AgentPicker, ChatPanel, EntityInfoPanel, EntityPicker), BottomPanel (with TerminalPanel), ActivityBar, StatusBar, FolderBrowser
- **molecules**: FileTreeNode
- **atoms**: ActivityBarIcon

## Shared Components Used
- Button, Icon, Input, Badge, Typography
- ChatMessage (for AI code chat)
- ChatInput

## Hooks
- File tree loading hook
- Tab management hook

## Contexts
- `EditorContext` — manages open files, active tab, cursor position
- `ProjectContext` — manages project root, file list, project state
- `TerminalContext` — manages terminal sessions and state

## tRPC Queries/Mutations
- `trpc.filesystem.readFile` — load file content
- `trpc.filesystem.writeFile` — save file changes
- `trpc.filesystem.listDirectory` — browse file tree
- `trpc.terminal.*` — terminal session management

## Feature Diagram
```mermaid
graph TD
  CodePage --> IDELayout
  IDELayout --> ActivityBar
  IDELayout --> LeftSidebar
  IDELayout --> EditorArea
  IDELayout --> BottomPanel
  IDELayout --> RightSidebar
  IDELayout --> StatusBar
  LeftSidebar --> FileExplorer
  LeftSidebar --> SearchPanel
  EditorArea --> TabBar
  BottomPanel --> TerminalPanel
  RightSidebar --> ChatPanel
  RightSidebar --> AgentPicker
  FileExplorer --> FileTreeNode
  FileExplorer --> trpc.filesystem.listDirectory
  EditorArea --> trpc.filesystem.readFile
  EditorArea --> trpc.filesystem.writeFile
```
