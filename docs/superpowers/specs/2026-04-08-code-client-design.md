# Lilka Code Client — Design Spec

## Overview

A VSCode-style IDE client for Lilka that allows users to edit code directly with integrated AI copilot capabilities. Agents and agencies act as copilots in the context of the open code, similar to Cursor/Windsurf.

**Approach:** Monaco Editor standalone + custom React layout.

## Scope

### In Scope (MVP)
- Monaco Editor with LSP integration (TypeScript via `typescript-language-server`)
- Chat sidebar for conversing with agencies/agents in code context
- Terminal PTY (real shell via `node-pty` + `xterm.js`)
- File tree navigation
- Multi-tab editor
- Project-wide search/replace

### Out of Scope (Not planned)
- Diff view / merge conflicts
- Minimap
- Git integration (status, commits, branches in UI)
- Extension marketplace
- Collaborative editing
- Debugging (breakpoints, step-through)

## Layout

6-zone VSCode-style layout, all panels resizable and togglable:

```
┌──────────────────────────────────────────────────────────┐
│ Title Bar                                                │
├────┬────────┬──────────────────────────────┬─────────────┤
│    │        │ Tab Bar                      │             │
│ A  │  Left  │──────────────────────────────│   Right     │
│ c  │  Side  │                              │   Side      │
│ t  │  bar   │     Monaco Editor            │   bar       │
│    │        │                              │   (Chat)    │
│    │        │──────────────────────────────│             │
│    │        │ Bottom Panel (Terminal)       │             │
├────┴────────┴──────────────────────────────┴─────────────┤
│ Status Bar                                               │
└──────────────────────────────────────────────────────────┘
```

### Zones

| Zone | Width/Height | Content |
|------|-------------|---------|
| Activity Bar | 48px fixed | Icon strip: Files, Search, Agents, Agencies, Skills, Settings |
| Left Sidebar | ~220px, resizable | Dynamic: FileExplorer, SearchPanel, AgentsPanel, AgenciesPanel, SkillsPanel |
| Editor Area | flex (remaining) | Monaco Editor with multi-tab |
| Bottom Panel | ~160px, resizable | Terminal (PTY), Output, Problems — tabbed |
| Right Sidebar | ~320px, resizable | Chat with agencies/agents |
| Status Bar | ~24px fixed | Project, language, encoding, cursor, agent status |

## Directory Structure

```
src/client/
├── shared/                      # Shared library (new)
│   ├── components/
│   │   ├── atoms/               # Button, Input, Icon, Avatar, Badge, Select, Typography,
│   │   │                        # CollapsibleBlock, LoginButton
│   │   └── molecules/           # ChatMessage (+CodeBlock, ToolCallBlock, ThinkingBlock),
│   │                            # ChatInput, Toast, FormField, Card, ConfirmDialog, EmptyState
│   ├── hooks/                   # useAutoScroll, useDebounce, useConfirm, useFilteredList,
│   │                            # useStreamEventHandler, useStreamExecution, useAttachments
│   ├── contexts/                # AuthContext (Auth0)
│   ├── service/                 # tRPC client setup (TRPCProvider)
│   ├── tokens/                  # tokens.css (design system)
│   ├── types/                   # ChatMessage, Agency, SubagentState, ToolCallState, MessagePart
│   ├── utils/                   # stream.ts, stream-parser.ts, model-grouping.ts
│   └── constants/               # provider-colors.ts
│
├── cowork/                      # Finder-style client (existing, refactored to use shared)
│
└── code/                        # VSCode-style client (new)
    ├── main.tsx
    ├── index.html
    ├── config.ts
    ├── vite.config.ts
    ├── components/
    │   ├── atoms/
    │   │   ├── ActivityBarIcon/
    │   │   ├── TabItem/
    │   │   ├── StatusBarSegment/
    │   │   └── ResizeHandle/
    │   ├── molecules/
    │   │   ├── EditorTab/
    │   │   ├── FileTreeNode/
    │   │   ├── SearchResult/
    │   │   ├── AgentListItem/
    │   │   ├── ChatBubble/
    │   │   └── TerminalTab/
    │   ├── organisms/
    │   │   ├── ActivityBar/
    │   │   ├── LeftSidebar/
    │   │   │   ├── FileExplorer/
    │   │   │   ├── SearchPanel/
    │   │   │   ├── AgentsPanel/
    │   │   │   ├── AgenciesPanel/
    │   │   │   └── SkillsPanel/
    │   │   ├── EditorArea/
    │   │   │   ├── EditorArea.tsx
    │   │   │   ├── MonacoEditor.tsx
    │   │   │   └── TabBar.tsx
    │   │   ├── BottomPanel/
    │   │   │   ├── BottomPanel.tsx
    │   │   │   ├── TerminalPanel.tsx
    │   │   │   ├── OutputPanel.tsx
    │   │   │   └── ProblemsPanel.tsx
    │   │   ├── RightSidebar/
    │   │   │   ├── ChatPanel.tsx
    │   │   │   ├── AgentPicker.tsx
    │   │   │   └── ChatHistory.tsx
    │   │   └── StatusBar/
    │   ├── templates/
    │   │   └── IDELayout/
    │   └── pages/
    │       └── Workspace/
    │           ├── Workspace.tsx
    │           └── WorkspaceContext.tsx
    ├── hooks/
    │   ├── useMonacoEditor.ts
    │   ├── useTerminal.ts
    │   ├── useLSP.ts
    │   ├── useEditorTabs.ts
    │   ├── usePanelLayout.ts
    │   ├── useActivityBar.ts
    │   ├── useAgencyChat.ts
    │   ├── useProjectSearch.ts
    │   ├── useFileTree.ts
    │   └── useKeybindings.ts
    ├── contexts/
    │   ├── EditorContext.tsx
    │   ├── TerminalContext.tsx
    │   └── ProjectContext.tsx
    └── constants/
        ├── keybindings.ts
        └── panel-defaults.ts
```

## Components

### IDELayout (Template)

Root layout component. Manages 6-zone disposition with drag-resize handles.

- CSS Grid with `grid-template-columns` and `grid-template-rows`
- Resize handles between panels (`usePanelLayout` hook manages state)
- Collapsible panels via Activity Bar or keybindings
- Uses `allotment` library for split panes

### MonacoEditor

React wrapper over `monaco-editor` standalone.

- `useMonacoEditor` hook: creates instance, manages lifecycle (mount/unmount), configures workers
- `useLSP` hook: connects via `monaco-languageclient` to Language Server on backend (WebSocket)
- `useEditorTabs`: manages model per tab — each tab has a `monaco.editor.ITextModel` associated with the file
- Features: syntax highlighting, autocomplete, go-to-definition, find/replace
- Context for chat: provides active file, selection, cursor position to ChatPanel

### TerminalPanel

React wrapper over `xterm.js` with `xterm-addon-fit`.

- PTY backend via WebSocket (new server module)
- Bidirectional WebSocket: stdin from browser → PTY, stdout from PTY → browser
- Multiple terminal sessions (tabs in bottom panel)
- Auto-resize: `xterm-addon-fit` recalculates cols/rows on panel resize, sends SIGWINCH

### ChatPanel (Right Sidebar)

Chat for conversing with agencies/agents in code context.

- **AgentPicker**: dropdown to select agency or individual agent
- **Auto-context**: on message send, automatically attaches:
  - Active file (path + content + language)
  - Current selection (text + line range) if any
  - List of open file paths
  - Recent terminal output (optional)
  - Project root path
- **Streaming**: uses `useAgencyChat` (based on shared hook) for response streaming
- **Tool calls**: renders tool calls inline (edit_file, run_command, read_file) with status
- **History**: collapsible sidebar with previous conversation history

### Activity Bar + Left Sidebar

Activity Bar is a vertical icon strip controlling Left Sidebar content.

| Icon | Sidebar Content | Description |
|------|----------------|-------------|
| Files | FileExplorer | Project file tree |
| Search | SearchPanel | Full-text project search |
| Agents | AgentsPanel | Available agents list and config |
| Agencies | AgenciesPanel | Agencies list with status |
| Skills | SkillsPanel | Available skills for agents |

### StatusBar

Bottom bar with contextual info:
- **Left**: project name, problems count
- **Right**: active file language, encoding (UTF-8), cursor position (Ln/Col), agent status (idle/thinking/executing)

## Server-Side Additions

### Filesystem Write Endpoint

The existing `filesystem` module only has read operations (`listDirectory`, `readFile`, `readFileBinary`, `getFileStat`). A `writeFile` mutation must be added to support saving files from the editor:

```
FilesystemRouter:
  + writeFile(path: string, content: string) → { success: boolean }
```

### PTY Service (Terminal)

New `terminal` module:

```
src/server/modules/lilka/terminal/
├── domain/
│   ├── services/terminal.service.ts    # Creates/manages PTY sessions via node-pty
│   └── entities/terminal-session.ts    # Session metadata
├── inbound/
│   └── terminal.gateway.ts            # WebSocket gateway (@WebSocketGateway)
└── terminal.module.ts
```

- Uses `node-pty` to create pseudo-terminals
- WebSocket gateway for bidirectional communication (input/output/resize)
- Supports multiple simultaneous sessions
- Auto-cleanup on client disconnect

### LSP Proxy Service

New `lsp` module:

```
src/server/modules/lilka/lsp/
├── domain/
│   ├── services/lsp-manager.service.ts  # Spawns and manages language servers
│   └── types/lsp.types.ts
├── inbound/
│   └── lsp.gateway.ts                  # WebSocket gateway for LSP messages
└── lsp.module.ts
```

- Spawns local language servers (`typescript-language-server` for MVP)
- WebSocket proxy between Monaco in browser and local language server
- Protocol: LSP over WebSocket (JSON-RPC)
- MVP: TypeScript/JavaScript only

## Shared Library

Components, hooks, and utilities extracted from `cowork` into `src/client/shared/`:

| Category | What Migrates |
|----------|--------------|
| Atoms | Button, Input, Icon, Avatar, Badge, Select, Typography, CollapsibleBlock, LoginButton |
| Molecules | ChatMessage (+CodeBlock, ToolCallBlock, ThinkingBlock), ChatInput, Toast, FormField, Card, ConfirmDialog, EmptyState |
| Hooks | useAutoScroll, useDebounce, useConfirm, useFilteredList, useStreamEventHandler, useStreamExecution, useAttachments |
| Contexts | AuthContext (Auth0 integration) |
| Service | tRPC client setup (TRPCProvider, httpLink, subscriptionLink) |
| Tokens | tokens.css (complete design system) |
| Types | ChatMessage, Agency, SubagentState, ToolCallState, MessagePart |
| Utils | stream.ts, stream-parser.ts, model-grouping.ts |
| Constants | provider-colors.ts |

The `cowork` client will be refactored to import from `@/client/shared/`.

## Data Flow

```
User Action                    Flow
─────────────                  ────
Type code          → Monaco Editor → local model (in-memory)
Save file          → Monaco → tRPC filesystem.writeFile → disk
Open file          → FileTree click → tRPC filesystem.readFile → Monaco model
Chat message       → ChatPanel → collect context → tRPC messages.stream → SSE streaming
Terminal input     → xterm.js → WebSocket → PTY → shell
Terminal output    → shell → PTY → WebSocket → xterm.js
LSP autocomplete   → Monaco → WebSocket → LSP Proxy → typescript-language-server
Search project     → SearchPanel → tRPC filesystem + grep-like search → results
Agent tool call    → streaming response → parse tool call → show in chat
```

## Chat Context Interface

```typescript
interface ChatContext {
  activeFile: {
    path: string
    content: string
    language: string
  } | null
  selection: {
    text: string
    startLine: number
    endLine: number
  } | null
  openFiles: string[]
  terminalOutput?: string
  projectRoot: string
}
```

## Keybindings

| Shortcut | Action |
|----------|--------|
| Ctrl+B | Toggle left sidebar |
| Ctrl+` | Toggle terminal |
| Ctrl+J | Toggle bottom panel |
| Ctrl+Shift+E | Focus file explorer |
| Ctrl+Shift+F | Project-wide search |
| Ctrl+P | Quick file open (fuzzy finder) |
| Ctrl+W | Close active tab |
| Ctrl+Tab | Next tab |
| Ctrl+Shift+Tab | Previous tab |
| Ctrl+L | Focus chat input |
| Ctrl+S | Save active file |

## New Dependencies

| Package | Purpose |
|---------|---------|
| `monaco-editor` | Code editor |
| `monaco-languageclient` | LSP client for Monaco |
| `vscode-languageclient` | Base LSP protocol |
| `vscode-ws-jsonrpc` | WebSocket transport for LSP |
| `xterm` | Terminal emulator |
| `xterm-addon-fit` | Auto-resize terminal |
| `xterm-addon-web-links` | Clickable links in terminal |
| `node-pty` | PTY on server (pseudo-terminal) |
| `typescript-language-server` | LSP server for TS/JS |
| `allotment` | Resizable split panes (React) |
