# code

## Purpose
IDE-style surface for editing code with an AI co-pilot: Monaco editor, file explorer, terminal, language servers, and a chat panel driving spec-driven agencies.

## Responsibilities
- Browse and open files in a project root via a folder browser and tree explorer
- Edit source in Monaco with multi-tab support and LSP-powered diagnostics
- Run commands in an embedded terminal over a tRPC subscription
- Converse with an agent or agency inside the editor (contextual @file chips, spec-driven flow visualization)

## User Interactions
- Pick a project directory on first load (FolderBrowser)
- Open files from the explorer; switch between open tabs
- Run shell commands in the bottom terminal
- Chat with an agency; watch the Spec → Plan → Impl → Tests → Review flow update as steps complete
- Toggle the chat panel on/off from the activity bar

## User Stories
- "As a developer I let an agency draft the implementation plan before touching code."
- "As a developer I ask the assistant to refactor files I mention with `@filename` chips."
