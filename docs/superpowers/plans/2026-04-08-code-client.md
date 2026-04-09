# Lilka Code Client — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a VSCode-style IDE client for Lilka with Monaco Editor, LSP integration, PTY terminal, and AI copilot chat sidebar.

**Architecture:** Monaco Editor standalone + custom React layout with `allotment` for resizable panels. Server-side PTY and LSP via tRPC subscriptions (not WebSocket gateways — the codebase uses tRPC subscriptions for all real-time communication). Shared component library extracted from cowork.

**Tech Stack:** React 19, Vite, Monaco Editor, monaco-languageclient, xterm.js, node-pty, allotment, tRPC, NestJS, TypeORM

**Spec:** `docs/superpowers/specs/2026-04-08-code-client-design.md`

**Spec correction:** The spec mentions `@WebSocketGateway` for terminal and LSP modules. The actual codebase uses **tRPC subscriptions** (`@Subscription` with async generators) for all real-time communication. This plan follows the existing pattern.

---

## File Structure

### Phase 1: Shared Library

```
src/client/shared/
├── tokens/tokens.css                    # Move from cowork/tokens/
├── types/index.ts                       # Move from cowork/types/
├── constants/provider-colors.ts         # Move from cowork/constants/
├── utils/stream.ts                      # Move from cowork/utils/
├── utils/stream-parser.ts              # Move from cowork/utils/
├── service/index.tsx                    # Move from cowork/service/
├── config.ts                           # Move from cowork/ (parameterized)
├── contexts/AuthContext.tsx             # Move from cowork/contexts/
├── components/atoms/Button/             # Move from cowork
├── components/atoms/Input/              # Move from cowork
├── components/atoms/Icon/               # Move from cowork
├── components/atoms/Avatar/             # Move from cowork
├── components/atoms/Badge/              # Move from cowork
├── components/atoms/Select/             # Move from cowork
├── components/atoms/Typography/         # Move from cowork
├── components/atoms/CollapsibleBlock/   # Move from cowork
├── components/atoms/FileAttachmentChip/ # Move from cowork
├── components/atoms/LoginButton/        # Move from cowork
├── components/atoms/index.ts            # Barrel export
├── components/molecules/ChatMessage/    # Move from cowork (+ sub-components)
├── components/molecules/ChatInput/      # Move from cowork
├── components/molecules/Toast/          # Move from cowork
├── components/molecules/FormField/      # Move from cowork
├── components/molecules/Card/           # Move from cowork
├── components/molecules/ConfirmDialog/  # Move from cowork
├── components/molecules/EmptyState/     # Move from cowork
├── components/molecules/index.ts        # Barrel export
├── hooks/useAutoScroll.ts               # Move from cowork
├── hooks/useDebounce.ts                 # Move from cowork
├── hooks/useConfirm.ts                  # Move from cowork
├── hooks/useFilteredList.ts             # Move from cowork
├── hooks/useStreamEventHandler.ts       # Move from cowork
├── hooks/useStreamExecution.ts          # Move from cowork
├── hooks/useAttachments.ts              # Move from cowork
└── hooks/index.ts                       # Barrel export
```

### Phase 2: Server Additions

```
src/server/modules/lilka/filesystem/
├── inbound/dtos/filesystem.dtos.ts      # Add WriteFileInput/Output
├── inbound/routers/filesystem.router.ts # Add writeFile mutation
└── domain/services/filesystem.service.ts # Add writeFile method

src/server/modules/lilka/terminal/
├── terminal.module.ts
├── domain/
│   ├── services/terminal.service.ts     # PTY session management via node-pty
│   └── types/terminal.types.ts          # TerminalSession, TerminalInput/Output
├── inbound/
│   ├── routers/terminal.router.ts       # tRPC router with subscriptions
│   └── dtos/terminal.dtos.ts            # Zod schemas
└── (no outbound — node-pty is in domain)

src/server/modules/lilka/lsp/
├── lsp.module.ts
├── domain/
│   ├── services/lsp-manager.service.ts  # Spawn/manage language servers
│   └── types/lsp.types.ts              # LSP types
├── inbound/
│   ├── routers/lsp.router.ts           # tRPC router with subscriptions
│   └── dtos/lsp.dtos.ts               # Zod schemas
└── (no outbound — child_process in domain)
```

### Phase 3–8: Code Client

```
src/client/code/
├── main.tsx
├── index.html
├── config.ts
├── vite.config.ts
├── components/
│   ├── atoms/
│   │   ├── ActivityBarIcon/ActivityBarIcon.tsx
│   │   ├── ActivityBarIcon/ActivityBarIcon.css
│   │   ├── StatusBarSegment/StatusBarSegment.tsx
│   │   ├── StatusBarSegment/StatusBarSegment.css
│   │   ├── ResizeHandle/ResizeHandle.tsx
│   │   └── ResizeHandle/ResizeHandle.css
│   ├── molecules/
│   │   ├── EditorTab/EditorTab.tsx
│   │   ├── EditorTab/EditorTab.css
│   │   ├── FileTreeNode/FileTreeNode.tsx
│   │   ├── FileTreeNode/FileTreeNode.css
│   │   ├── SearchResult/SearchResult.tsx
│   │   ├── SearchResult/SearchResult.css
│   │   ├── AgentListItem/AgentListItem.tsx
│   │   ├── AgentListItem/AgentListItem.css
│   │   ├── ChatBubble/ChatBubble.tsx
│   │   ├── ChatBubble/ChatBubble.css
│   │   └── TerminalTab/TerminalTab.tsx
│   ├── organisms/
│   │   ├── ActivityBar/ActivityBar.tsx
│   │   ├── ActivityBar/ActivityBar.css
│   │   ├── LeftSidebar/LeftSidebar.tsx
│   │   ├── LeftSidebar/FileExplorer/FileExplorer.tsx
│   │   ├── LeftSidebar/FileExplorer/FileExplorer.css
│   │   ├── LeftSidebar/SearchPanel/SearchPanel.tsx
│   │   ├── LeftSidebar/SearchPanel/SearchPanel.css
│   │   ├── LeftSidebar/AgentsPanel/AgentsPanel.tsx
│   │   ├── LeftSidebar/AgenciesPanel/AgenciesPanel.tsx
│   │   ├── LeftSidebar/SkillsPanel/SkillsPanel.tsx
│   │   ├── EditorArea/EditorArea.tsx
│   │   ├── EditorArea/EditorArea.css
│   │   ├── EditorArea/MonacoEditor.tsx
│   │   ├── EditorArea/TabBar.tsx
│   │   ├── EditorArea/TabBar.css
│   │   ├── BottomPanel/BottomPanel.tsx
│   │   ├── BottomPanel/BottomPanel.css
│   │   ├── BottomPanel/TerminalPanel.tsx
│   │   ├── BottomPanel/OutputPanel.tsx
│   │   ├── BottomPanel/ProblemsPanel.tsx
│   │   ├── RightSidebar/ChatPanel.tsx
│   │   ├── RightSidebar/ChatPanel.css
│   │   ├── RightSidebar/AgentPicker.tsx
│   │   ├── RightSidebar/ChatHistory.tsx
│   │   └── StatusBar/StatusBar.tsx
│   │   └── StatusBar/StatusBar.css
│   ├── templates/
│   │   └── IDELayout/IDELayout.tsx
│   │   └── IDELayout/IDELayout.css
│   └── pages/
│       └── Workspace/Workspace.tsx
│       └── Workspace/WorkspaceContext.tsx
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

---

## Phase 1: Shared Library Extraction

### Task 1: Create shared directory and move zero-dependency files

**Files:**
- Create: `src/client/shared/tokens/tokens.css`
- Create: `src/client/shared/types/index.ts`
- Create: `src/client/shared/constants/provider-colors.ts`
- Create: `src/client/shared/utils/stream-parser.ts`

These 4 files have zero internal dependencies — they can be moved as-is.

- [ ] **Step 1: Create shared directory structure**

```bash
mkdir -p src/client/shared/{tokens,types,constants,utils,service,contexts,components/{atoms,molecules},hooks}
```

- [ ] **Step 2: Move tokens.css**

```bash
cp src/client/cowork/tokens/tokens.css src/client/shared/tokens/tokens.css
```

- [ ] **Step 3: Move types/index.ts**

```bash
cp src/client/cowork/types/index.ts src/client/shared/types/index.ts
```

- [ ] **Step 4: Move constants/provider-colors.ts**

```bash
cp src/client/cowork/constants/provider-colors.ts src/client/shared/constants/provider-colors.ts
```

- [ ] **Step 5: Move utils/stream-parser.ts**

```bash
cp src/client/cowork/utils/stream-parser.ts src/client/shared/utils/stream-parser.ts
```

- [ ] **Step 6: Commit**

```bash
git add src/client/shared/
git commit -m "feat(shared): create shared client library with zero-dependency files"
```

---

### Task 2: Move config, service, and stream utils to shared

**Files:**
- Create: `src/client/shared/config.ts`
- Create: `src/client/shared/service/index.tsx`
- Create: `src/client/shared/utils/stream.ts`

These files have dependencies on server types (AppRouter, stream events) but those are import-only type references via `@/` alias — they work from any client directory.

- [ ] **Step 1: Copy config.ts**

```bash
cp src/client/cowork/config.ts src/client/shared/config.ts
```

- [ ] **Step 2: Copy service/index.tsx**

Copy the tRPC provider setup. Update its import to use shared config:

```bash
cp src/client/cowork/service/index.tsx src/client/shared/service/index.tsx
```

Edit `src/client/shared/service/index.tsx` — change the config import:

```typescript
// Before:
import { config } from '../config';
// After (same relative path, just confirming):
import { config } from '../config';
```

The relative import `../config` resolves correctly from `shared/service/` to `shared/config.ts`.

- [ ] **Step 3: Copy utils/stream.ts**

```bash
cp src/client/cowork/utils/stream.ts src/client/shared/utils/stream.ts
```

No changes needed — it imports from `@/server/...` which resolves via path alias.

- [ ] **Step 4: Commit**

```bash
git add src/client/shared/
git commit -m "feat(shared): add config, tRPC service, and stream utils"
```

---

### Task 3: Move AuthContext to shared

**Files:**
- Create: `src/client/shared/contexts/AuthContext.tsx`

- [ ] **Step 1: Copy AuthContext**

```bash
cp src/client/cowork/contexts/AuthContext.tsx src/client/shared/contexts/AuthContext.tsx
```

- [ ] **Step 2: Update imports in AuthContext.tsx**

Edit `src/client/shared/contexts/AuthContext.tsx` — change the trpc import:

```typescript
// Before:
import { trpc } from '../service';
// After:
import { trpc } from '../service';
```

Same relative path — resolves to `shared/service/index.tsx`. No change needed.

- [ ] **Step 3: Commit**

```bash
git add src/client/shared/contexts/
git commit -m "feat(shared): add AuthContext"
```

---

### Task 4: Move atom components to shared

**Files:**
- Create: `src/client/shared/components/atoms/` (all atom directories)
- Create: `src/client/shared/components/atoms/index.ts`

- [ ] **Step 1: Copy all atom component directories**

```bash
# Copy each atom directory
for atom in Button Input Icon Avatar Badge Select Typography CollapsibleBlock FileAttachmentChip LoginButton; do
  cp -r "src/client/cowork/components/atoms/$atom" "src/client/shared/components/atoms/$atom"
done
```

- [ ] **Step 2: Fix LoginButton imports**

Edit `src/client/shared/components/atoms/LoginButton/LoginButton.tsx` — update relative imports to use shared paths:

```typescript
// Before:
import { useAuth } from '../../../contexts/AuthContext';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';
import { Icon } from '../Icon/Icon';

// After:
import { useAuth } from '../../../contexts/AuthContext';
import { Icon } from '../Icon/Icon';
```

Note: `usePanel` is workspace-specific. LoginButton needs to be reviewed — if it depends on `usePanel` for navigation, it may need the dependency injected via props instead. Read the actual LoginButton implementation first and adapt accordingly.

- [ ] **Step 3: Create barrel export**

Create `src/client/shared/components/atoms/index.ts`:

```typescript
export { Button } from './Button';
export { Input } from './Input';
export { Icon } from './Icon';
export { Badge } from './Badge';
export { Select } from './Select';
export { Typography } from './Typography';
export { FileAttachmentChip } from './FileAttachmentChip';
```

Note: Avatar, CollapsibleBlock, and LoginButton don't have barrel exports in cowork — export them directly from their files if needed.

- [ ] **Step 4: Commit**

```bash
git add src/client/shared/components/atoms/
git commit -m "feat(shared): add atom components"
```

---

### Task 5: Move molecule components to shared

**Files:**
- Create: `src/client/shared/components/molecules/` (all molecule directories)
- Create: `src/client/shared/components/molecules/index.ts`

- [ ] **Step 1: Copy molecule directories**

```bash
for mol in ChatMessage ChatInput Toast FormField Card ConfirmDialog EmptyState; do
  cp -r "src/client/cowork/components/molecules/$mol" "src/client/shared/components/molecules/$mol"
done
```

- [ ] **Step 2: Fix internal imports in molecules**

Molecules import atoms — these relative paths need updating since the directory structure is the same (`../atoms/`). Read each molecule file and verify the imports resolve correctly within the shared tree. Key files to check:

- `ChatMessage/ChatMessage.tsx` — imports `FileAttachmentChip` atom, `CollapsibleBlock` atom
- `ChatMessage/ToolCallBlock.tsx` — imports `CollapsibleBlock`
- `ChatMessage/SubagentBlock.tsx` — imports `CollapsibleBlock`
- `ChatMessage/ThinkingBlock.tsx` — imports `CollapsibleBlock`, `useAutoScroll`
- `ChatInput/ChatInput.tsx` — imports `FileAttachmentChip`, `useAttachments`
- `FormField/FormField.tsx` — imports `Input`, `Typography`
- `EmptyState/EmptyState.tsx` — imports `Icon`, `Typography`
- `ConfirmDialog/ConfirmDialog.tsx` — imports `Button`, `Typography`

Update any imports that reference `../../hooks/` to point to `../../../hooks/` (going from `shared/components/molecules/X/` to `shared/hooks/`).

- [ ] **Step 3: Create barrel export**

Create `src/client/shared/components/molecules/index.ts`:

```typescript
export { ChatMessage, TypingIndicator } from './ChatMessage';
export { ChatInput } from './ChatInput';
export { Toast, ToastRenderer, useToast } from './Toast/Toast';
export { FormField } from './FormField';
export { Card } from './Card';
export { ConfirmDialog } from './ConfirmDialog/ConfirmDialog';
export { EmptyState } from './EmptyState/EmptyState';
```

- [ ] **Step 4: Commit**

```bash
git add src/client/shared/components/molecules/
git commit -m "feat(shared): add molecule components"
```

---

### Task 6: Move hooks to shared

**Files:**
- Create: `src/client/shared/hooks/` (pure React hooks only)
- Create: `src/client/shared/hooks/index.ts`

Only move hooks that don't depend on tRPC directly (pure React hooks) plus `useStreamEventHandler` and `useStreamExecution` which manage streaming state.

- [ ] **Step 1: Copy pure hooks**

```bash
for hook in useAutoScroll useDebounce useConfirm useFilteredList useStreamEventHandler useStreamExecution useAttachments; do
  cp "src/client/cowork/hooks/${hook}.ts" "src/client/shared/hooks/${hook}.ts"
done
```

- [ ] **Step 2: Fix imports in hooks**

`useStreamExecution.ts` imports `executeStream` — update the path:

```typescript
// Before:
import { executeStream } from '../utils/stream';
// After:
import { executeStream } from '../utils/stream';
```

Same relative path from `shared/hooks/` to `shared/utils/`. Verify and adjust if needed.

- [ ] **Step 3: Create barrel export**

Create `src/client/shared/hooks/index.ts`:

```typescript
export { useAutoScroll } from './useAutoScroll';
export { useDebouncedCallback } from './useDebounce';
export { useConfirm } from './useConfirm';
export { useFilteredList } from './useFilteredList';
export { useStreamEventHandler } from './useStreamEventHandler';
export { useStreamExecution } from './useStreamExecution';
export { useAttachments } from './useAttachments';
```

- [ ] **Step 4: Commit**

```bash
git add src/client/shared/hooks/
git commit -m "feat(shared): add shared hooks"
```

---

### Task 7: Update cowork to import from shared

**Files:**
- Modify: All cowork files that now have shared equivalents

- [ ] **Step 1: Delete moved files from cowork**

```bash
# Delete files that are now in shared
rm -rf src/client/cowork/tokens/
rm -rf src/client/cowork/types/
rm -rf src/client/cowork/constants/
rm -rf src/client/cowork/utils/
rm -rf src/client/cowork/service/
rm -rf src/client/cowork/contexts/
rm -rf src/client/cowork/components/atoms/Button
rm -rf src/client/cowork/components/atoms/Input
rm -rf src/client/cowork/components/atoms/Icon
rm -rf src/client/cowork/components/atoms/Avatar
rm -rf src/client/cowork/components/atoms/Badge
rm -rf src/client/cowork/components/atoms/Select
rm -rf src/client/cowork/components/atoms/Typography
rm -rf src/client/cowork/components/atoms/CollapsibleBlock
rm -rf src/client/cowork/components/atoms/FileAttachmentChip
rm -rf src/client/cowork/components/atoms/LoginButton
rm -rf src/client/cowork/components/molecules/ChatMessage
rm -rf src/client/cowork/components/molecules/ChatInput
rm -rf src/client/cowork/components/molecules/Toast
rm -rf src/client/cowork/components/molecules/FormField
rm -rf src/client/cowork/components/molecules/Card
rm -rf src/client/cowork/components/molecules/ConfirmDialog
rm -rf src/client/cowork/components/molecules/EmptyState
rm src/client/cowork/hooks/useAutoScroll.ts
rm src/client/cowork/hooks/useDebounce.ts
rm src/client/cowork/hooks/useConfirm.ts
rm src/client/cowork/hooks/useFilteredList.ts
rm src/client/cowork/hooks/useStreamEventHandler.ts
rm src/client/cowork/hooks/useStreamExecution.ts
rm src/client/cowork/hooks/useAttachments.ts
```

- [ ] **Step 2: Update cowork barrel exports**

Update `src/client/cowork/components/atoms/index.ts` to re-export from shared:

```typescript
export { Button } from '@/client/shared/components/atoms/Button';
export { Input } from '@/client/shared/components/atoms/Input';
export { Icon } from '@/client/shared/components/atoms/Icon';
export { Badge } from '@/client/shared/components/atoms/Badge';
export { Select } from '@/client/shared/components/atoms/Select';
export { Typography } from '@/client/shared/components/atoms/Typography';
export { FileAttachmentChip } from '@/client/shared/components/atoms/FileAttachmentChip';
```

Update `src/client/cowork/components/molecules/index.ts` to re-export from shared:

```typescript
export { ChatMessage, TypingIndicator } from '@/client/shared/components/molecules/ChatMessage';
export { ChatInput } from '@/client/shared/components/molecules/ChatInput';
export { FormField } from '@/client/shared/components/molecules/FormField';
export { Card } from '@/client/shared/components/molecules/Card';
```

- [ ] **Step 3: Update all cowork imports**

Search and replace across all remaining cowork files:

```
# Pattern replacements needed:
'../tokens/tokens.css'       → '@/client/shared/tokens/tokens.css'
'../types'                   → '@/client/shared/types'
'../constants/'              → '@/client/shared/constants/'
'../utils/stream'            → '@/client/shared/utils/stream'
'../utils/stream-parser'     → '@/client/shared/utils/stream-parser'
'../service'                 → '@/client/shared/service'
'../contexts/AuthContext'    → '@/client/shared/contexts/AuthContext'
```

Use grep to find all files importing from these paths and update them. Each file's relative path depth will differ — use the `@/` alias for all shared imports.

- [ ] **Step 4: Update cowork main.tsx**

Edit `src/client/cowork/main.tsx`:

```typescript
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Workspace } from './components/pages/Workspace/Workspace';
import { AuthProvider } from '@/client/shared/contexts/AuthContext';
import { TRPCProvider } from '@/client/shared/service';
import '@/client/shared/tokens/tokens.css';
```

- [ ] **Step 5: Verify cowork builds**

```bash
bun run typecheck
```

Fix any remaining import errors until typecheck passes.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor(cowork): use shared library for components, hooks, and utils"
```

---

## Phase 2: Server Additions

### Task 8: Add writeFile mutation to filesystem module

**Files:**
- Modify: `src/server/modules/lilka/filesystem/inbound/dtos/filesystem.dtos.ts`
- Modify: `src/server/modules/lilka/filesystem/inbound/routers/filesystem.router.ts`
- Modify: `src/server/modules/lilka/filesystem/domain/services/filesystem.service.ts`
- Test: `test/lilka/integration/filesystem/` (new)

- [ ] **Step 1: Write the failing test**

Create `test/lilka/integration/filesystem/write-file.test.ts`:

```typescript
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { FilesystemService } from '@/server/modules/lilka/filesystem/domain/services/filesystem.service';

describe('FilesystemService.writeFile', () => {
  let service: FilesystemService;
  let testDir: string;

  beforeAll(async () => {
    service = new FilesystemService();
    testDir = await fs.mkdtemp(join(tmpdir(), 'lilka-fs-test-'));
  });

  afterAll(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it('should write content to a new file', async () => {
    const filePath = join(testDir, 'test.txt');
    const content = 'hello world';

    const result = await service.writeFile(filePath, content);

    expect(result.success).toBe(true);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe(content);
  });

  it('should create parent directories if they do not exist', async () => {
    const filePath = join(testDir, 'nested', 'deep', 'file.ts');
    const content = 'export const x = 1;';

    const result = await service.writeFile(filePath, content);

    expect(result.success).toBe(true);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe(content);
  });

  it('should overwrite existing file', async () => {
    const filePath = join(testDir, 'overwrite.txt');
    await fs.writeFile(filePath, 'old content');

    const result = await service.writeFile(filePath, 'new content');

    expect(result.success).toBe(true);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe('new content');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
bun test test/lilka/integration/filesystem/write-file.test.ts
```

Expected: FAIL — `writeFile` method does not exist on `FilesystemService`.

- [ ] **Step 3: Add writeFile DTO**

Edit `src/server/modules/lilka/filesystem/inbound/dtos/filesystem.dtos.ts` — add at the end:

```typescript
export const WriteFileInput = z.object({
  path: z.string(),
  content: z.string(),
});

export const WriteFileOutput = z.object({
  success: z.boolean(),
});
```

- [ ] **Step 4: Add writeFile to service**

Edit `src/server/modules/lilka/filesystem/domain/services/filesystem.service.ts` — add method:

```typescript
async writeFile(filePath: string, content: string): Promise<{ success: boolean }> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(filePath, content, 'utf-8');
  return { success: true };
}
```

Ensure `path` is imported from `node:path` and `fs` from `node:fs/promises` (these should already be imported).

- [ ] **Step 5: Add writeFile mutation to router**

Edit `src/server/modules/lilka/filesystem/inbound/routers/filesystem.router.ts`:

Add import for `Mutation`:
```typescript
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
```

Add import for new DTOs:
```typescript
import {
  // ...existing imports...
  WriteFileInput,
  WriteFileOutput,
} from '../dtos/filesystem.dtos';
```

Add mutation method:
```typescript
@Mutation({
  input: WriteFileInput,
  output: WriteFileOutput,
})
writeFile(@Input() data: { path: string; content: string }) {
  return this.filesystemService.writeFile(data.path, data.content);
}
```

- [ ] **Step 6: Run test to verify it passes**

```bash
bun test test/lilka/integration/filesystem/write-file.test.ts
```

Expected: PASS — all 3 tests green.

- [ ] **Step 7: Regenerate tRPC router**

```bash
bun run trpc:generate
```

- [ ] **Step 8: Commit**

```bash
git add src/server/modules/lilka/filesystem/ test/lilka/integration/filesystem/
git commit -m "feat(filesystem): add writeFile mutation for code editor save"
```

---

### Task 9: Create terminal module — PTY service

**Files:**
- Create: `src/server/modules/lilka/terminal/terminal.module.ts`
- Create: `src/server/modules/lilka/terminal/domain/types/terminal.types.ts`
- Create: `src/server/modules/lilka/terminal/domain/services/terminal.service.ts`
- Create: `src/server/modules/lilka/terminal/inbound/dtos/terminal.dtos.ts`
- Create: `src/server/modules/lilka/terminal/inbound/routers/terminal.router.ts`
- Test: `test/lilka/integration/terminal/terminal-service.test.ts`

- [ ] **Step 1: Install node-pty**

```bash
bun add node-pty
```

- [ ] **Step 2: Create terminal types**

Create `src/server/modules/lilka/terminal/domain/types/terminal.types.ts`:

```typescript
export interface TerminalSession {
  id: string;
  pid: number;
  cols: number;
  rows: number;
  cwd: string;
  createdAt: Date;
}

export interface TerminalOutput {
  sessionId: string;
  data: string;
}

export interface TerminalResize {
  cols: number;
  rows: number;
}
```

- [ ] **Step 3: Write failing test for terminal service**

Create `test/lilka/integration/terminal/terminal-service.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'bun:test';
import { TerminalService } from '@/server/modules/lilka/terminal/domain/services/terminal.service';

describe('TerminalService', () => {
  let service: TerminalService;

  beforeEach(() => {
    service = new TerminalService();
  });

  afterEach(() => {
    service.destroyAll();
  });

  it('should create a terminal session', () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });

    expect(session.id).toBeDefined();
    expect(session.cols).toBe(80);
    expect(session.rows).toBe(24);
  });

  it('should list active sessions', () => {
    service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.create({ cols: 120, rows: 40, cwd: '/tmp' });

    const sessions = service.list();
    expect(sessions).toHaveLength(2);
  });

  it('should destroy a session', () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.destroy(session.id);

    const sessions = service.list();
    expect(sessions).toHaveLength(0);
  });

  it('should write to a terminal and receive output', async () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    const output: string[] = [];

    service.onData(session.id, (data) => output.push(data));
    service.write(session.id, 'echo hello\r');

    // Wait for shell to process
    await new Promise((resolve) => setTimeout(resolve, 500));

    const joined = output.join('');
    expect(joined).toContain('hello');
  });

  it('should resize a terminal', () => {
    const session = service.create({ cols: 80, rows: 24, cwd: '/tmp' });
    service.resize(session.id, { cols: 120, rows: 40 });

    const updated = service.get(session.id);
    expect(updated?.cols).toBe(120);
    expect(updated?.rows).toBe(40);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

```bash
bun test test/lilka/integration/terminal/terminal-service.test.ts
```

Expected: FAIL — module does not exist.

- [ ] **Step 5: Implement terminal service**

Create `src/server/modules/lilka/terminal/domain/services/terminal.service.ts`:

```typescript
import { Injectable } from '@nestjs/common';
import * as pty from 'node-pty';
import { randomUUID } from 'node:crypto';
import type { TerminalResize, TerminalSession } from '../types/terminal.types';

interface ManagedSession {
  meta: TerminalSession;
  process: pty.IPty;
  listeners: Array<(data: string) => void>;
}

@Injectable()
export class TerminalService {
  private sessions = new Map<string, ManagedSession>();

  create(options: { cols: number; rows: number; cwd: string }): TerminalSession {
    const id = randomUUID();
    const shell = process.env.SHELL || '/bin/zsh';

    const proc = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      env: process.env as Record<string, string>,
    });

    const managed: ManagedSession = {
      meta: {
        id,
        pid: proc.pid,
        cols: options.cols,
        rows: options.rows,
        cwd: options.cwd,
        createdAt: new Date(),
      },
      process: proc,
      listeners: [],
    };

    proc.onData((data) => {
      for (const listener of managed.listeners) {
        listener(data);
      }
    });

    this.sessions.set(id, managed);
    return managed.meta;
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.process.write(data);
  }

  resize(sessionId: string, size: TerminalResize): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.process.resize(size.cols, size.rows);
    session.meta.cols = size.cols;
    session.meta.rows = size.rows;
  }

  onData(sessionId: string, callback: (data: string) => void): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Terminal session ${sessionId} not found`);
    session.listeners.push(callback);
  }

  get(sessionId: string): TerminalSession | undefined {
    return this.sessions.get(sessionId)?.meta;
  }

  list(): TerminalSession[] {
    return Array.from(this.sessions.values()).map((s) => s.meta);
  }

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.process.kill();
    this.sessions.delete(sessionId);
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }
}
```

- [ ] **Step 6: Run test to verify it passes**

```bash
bun test test/lilka/integration/terminal/terminal-service.test.ts
```

Expected: PASS — all 5 tests green.

- [ ] **Step 7: Create terminal DTOs**

Create `src/server/modules/lilka/terminal/inbound/dtos/terminal.dtos.ts`:

```typescript
import { z } from 'zod';

export const CreateTerminalInput = z.object({
  cols: z.number().int().min(1).default(80),
  rows: z.number().int().min(1).default(24),
  cwd: z.string(),
});

export const TerminalSessionOutput = z.object({
  id: z.string().uuid(),
  pid: z.number(),
  cols: z.number(),
  rows: z.number(),
  cwd: z.string(),
  createdAt: z.date(),
});

export const TerminalWriteInput = z.object({
  sessionId: z.string().uuid(),
  data: z.string(),
});

export const TerminalResizeInput = z.object({
  sessionId: z.string().uuid(),
  cols: z.number().int().min(1),
  rows: z.number().int().min(1),
});

export const TerminalDestroyInput = z.string().uuid();

export const TerminalDataOutput = z.object({
  sessionId: z.string(),
  data: z.string(),
});

export const TerminalSubscribeInput = z.string().uuid();
```

- [ ] **Step 8: Create terminal router**

Create `src/server/modules/lilka/terminal/inbound/routers/terminal.router.ts`:

```typescript
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { TerminalService } from '../../domain/services/terminal.service';
import {
  CreateTerminalInput,
  TerminalDataOutput,
  TerminalDestroyInput,
  TerminalResizeInput,
  TerminalSessionOutput,
  TerminalSubscribeInput,
  TerminalWriteInput,
} from '../dtos/terminal.dtos';
import { z } from 'zod';

@Router()
export class TerminalRouter {
  constructor(private readonly terminalService: TerminalService) {}

  @Query({ output: z.array(TerminalSessionOutput) })
  listSessions() {
    return this.terminalService.list();
  }

  @Mutation({ input: CreateTerminalInput, output: TerminalSessionOutput })
  createSession(@Input() data: { cols: number; rows: number; cwd: string }) {
    return this.terminalService.create(data);
  }

  @Mutation({ input: TerminalWriteInput })
  write(@Input() data: { sessionId: string; data: string }) {
    this.terminalService.write(data.sessionId, data.data);
  }

  @Mutation({ input: TerminalResizeInput })
  resize(@Input() data: { sessionId: string; cols: number; rows: number }) {
    this.terminalService.resize(data.sessionId, { cols: data.cols, rows: data.rows });
  }

  @Mutation({ input: TerminalDestroyInput })
  destroySession(@Input() sessionId: string) {
    this.terminalService.destroy(sessionId);
  }

  @Subscription({ input: TerminalSubscribeInput, output: TerminalDataOutput })
  async *subscribe(@Input() sessionId: string) {
    const buffer: string[] = [];
    let resolve: (() => void) | null = null;

    this.terminalService.onData(sessionId, (data) => {
      buffer.push(data);
      resolve?.();
    });

    while (this.terminalService.get(sessionId)) {
      if (buffer.length === 0) {
        await new Promise<void>((r) => { resolve = r; });
      }
      while (buffer.length > 0) {
        yield { sessionId, data: buffer.shift()! };
      }
    }
  }
}
```

- [ ] **Step 9: Create terminal module**

Create `src/server/modules/lilka/terminal/terminal.module.ts`:

```typescript
import { Module } from '@nestjs/common';
import { TerminalService } from './domain/services/terminal.service';
import { TerminalRouter } from './inbound/routers/terminal.router';

@Module({
  providers: [TerminalRouter, TerminalService],
  exports: [TerminalService],
})
export class TerminalModule {}
```

- [ ] **Step 10: Register terminal module in app**

Edit `src/server/modules/lilka/app.module.ts`:

Add import:
```typescript
import { TerminalModule } from './terminal/terminal.module';
```

Add to DomainModules array:
```typescript
const DomainModules = [
  // ...existing modules...
  TerminalModule,
];
```

- [ ] **Step 11: Regenerate tRPC router**

```bash
bun run trpc:generate
```

- [ ] **Step 12: Run typecheck**

```bash
bun run typecheck
```

- [ ] **Step 13: Commit**

```bash
git add src/server/modules/lilka/terminal/ src/server/modules/lilka/app.module.ts test/lilka/integration/terminal/
git commit -m "feat(terminal): add PTY terminal service with tRPC subscriptions"
```

---

### Task 10: Create LSP module

**Files:**
- Create: `src/server/modules/lilka/lsp/lsp.module.ts`
- Create: `src/server/modules/lilka/lsp/domain/types/lsp.types.ts`
- Create: `src/server/modules/lilka/lsp/domain/services/lsp-manager.service.ts`
- Create: `src/server/modules/lilka/lsp/inbound/dtos/lsp.dtos.ts`
- Create: `src/server/modules/lilka/lsp/inbound/routers/lsp.router.ts`
- Test: `test/lilka/integration/lsp/lsp-manager.test.ts`

- [ ] **Step 1: Install LSP dependencies**

```bash
bun add vscode-languageserver-protocol
```

Note: `typescript-language-server` is a CLI tool — install globally or as devDependency:

```bash
bun add -d typescript-language-server typescript
```

- [ ] **Step 2: Create LSP types**

Create `src/server/modules/lilka/lsp/domain/types/lsp.types.ts`:

```typescript
export interface LspSession {
  id: string;
  language: string;
  rootPath: string;
  pid: number;
  status: 'starting' | 'running' | 'stopped';
}

export interface LspMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}
```

- [ ] **Step 3: Write failing test**

Create `test/lilka/integration/lsp/lsp-manager.test.ts`:

```typescript
import { describe, it, expect, afterEach } from 'bun:test';
import { LspManagerService } from '@/server/modules/lilka/lsp/domain/services/lsp-manager.service';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promises as fs } from 'node:fs';

describe('LspManagerService', () => {
  let service: LspManagerService;
  let testDir: string;

  beforeEach(async () => {
    service = new LspManagerService();
    testDir = await fs.mkdtemp(join(tmpdir(), 'lilka-lsp-test-'));
    // Create a minimal tsconfig for the language server
    await fs.writeFile(
      join(testDir, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { target: 'es2022' } }),
    );
  });

  afterEach(() => {
    service.destroyAll();
  });

  it('should start a TypeScript language server', async () => {
    const session = await service.start({
      language: 'typescript',
      rootPath: testDir,
    });

    expect(session.id).toBeDefined();
    expect(session.language).toBe('typescript');
    expect(session.status).toBe('running');
  });

  it('should list active sessions', async () => {
    await service.start({ language: 'typescript', rootPath: testDir });
    const sessions = service.list();
    expect(sessions).toHaveLength(1);
  });

  it('should stop a session', async () => {
    const session = await service.start({
      language: 'typescript',
      rootPath: testDir,
    });
    service.destroy(session.id);
    expect(service.list()).toHaveLength(0);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

```bash
bun test test/lilka/integration/lsp/lsp-manager.test.ts
```

Expected: FAIL — module does not exist.

- [ ] **Step 5: Implement LSP manager service**

Create `src/server/modules/lilka/lsp/domain/services/lsp-manager.service.ts`:

```typescript
import { Injectable } from '@nestjs/common';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { LspMessage, LspSession } from '../types/lsp.types';

interface ManagedLspSession {
  meta: LspSession;
  process: ChildProcess;
  listeners: Array<(message: LspMessage) => void>;
  buffer: string;
}

const LANGUAGE_SERVERS: Record<string, { command: string; args: string[] }> = {
  typescript: {
    command: 'typescript-language-server',
    args: ['--stdio'],
  },
};

@Injectable()
export class LspManagerService {
  private sessions = new Map<string, ManagedLspSession>();

  async start(options: { language: string; rootPath: string }): Promise<LspSession> {
    const serverConfig = LANGUAGE_SERVERS[options.language];
    if (!serverConfig) {
      throw new Error(`No language server configured for: ${options.language}`);
    }

    const id = randomUUID();
    const proc = spawn(serverConfig.command, serverConfig.args, {
      cwd: options.rootPath,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const managed: ManagedLspSession = {
      meta: {
        id,
        language: options.language,
        rootPath: options.rootPath,
        pid: proc.pid!,
        status: 'running',
      },
      process: proc,
      listeners: [],
      buffer: '',
    };

    proc.stdout!.on('data', (chunk: Buffer) => {
      managed.buffer += chunk.toString();
      this.processBuffer(managed);
    });

    proc.on('exit', () => {
      managed.meta.status = 'stopped';
      this.sessions.delete(id);
    });

    this.sessions.set(id, managed);

    // Send initialize request
    const initMessage: LspMessage = {
      jsonrpc: '2.0',
      id: 0,
      method: 'initialize',
      params: {
        processId: process.pid,
        rootUri: `file://${options.rootPath}`,
        capabilities: {},
      },
    };
    this.send(id, initMessage);

    // Wait briefly for initialization
    await new Promise((resolve) => setTimeout(resolve, 200));

    return managed.meta;
  }

  send(sessionId: string, message: LspMessage): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`LSP session ${sessionId} not found`);

    const content = JSON.stringify(message);
    const header = `Content-Length: ${Buffer.byteLength(content)}\r\n\r\n`;
    session.process.stdin!.write(header + content);
  }

  onMessage(sessionId: string, callback: (message: LspMessage) => void): void {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`LSP session ${sessionId} not found`);
    session.listeners.push(callback);
  }

  list(): LspSession[] {
    return Array.from(this.sessions.values()).map((s) => s.meta);
  }

  destroy(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.process.kill();
    this.sessions.delete(sessionId);
  }

  destroyAll(): void {
    for (const [id] of this.sessions) {
      this.destroy(id);
    }
  }

  private processBuffer(session: ManagedLspSession): void {
    while (true) {
      const headerEnd = session.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;

      const header = session.buffer.slice(0, headerEnd);
      const match = header.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        session.buffer = session.buffer.slice(headerEnd + 4);
        continue;
      }

      const contentLength = parseInt(match[1], 10);
      const contentStart = headerEnd + 4;

      if (session.buffer.length < contentStart + contentLength) break;

      const content = session.buffer.slice(contentStart, contentStart + contentLength);
      session.buffer = session.buffer.slice(contentStart + contentLength);

      try {
        const message = JSON.parse(content) as LspMessage;
        for (const listener of session.listeners) {
          listener(message);
        }
      } catch {
        // Skip malformed messages
      }
    }
  }
}
```

- [ ] **Step 6: Run test to verify it passes**

```bash
bun test test/lilka/integration/lsp/lsp-manager.test.ts
```

Expected: PASS (requires `typescript-language-server` to be installed).

- [ ] **Step 7: Create LSP DTOs**

Create `src/server/modules/lilka/lsp/inbound/dtos/lsp.dtos.ts`:

```typescript
import { z } from 'zod';

export const StartLspInput = z.object({
  language: z.string(),
  rootPath: z.string(),
});

export const LspSessionOutput = z.object({
  id: z.string().uuid(),
  language: z.string(),
  rootPath: z.string(),
  pid: z.number(),
  status: z.enum(['starting', 'running', 'stopped']),
});

export const LspSendInput = z.object({
  sessionId: z.string().uuid(),
  message: z.object({
    jsonrpc: z.literal('2.0'),
    id: z.union([z.number(), z.string()]).optional(),
    method: z.string().optional(),
    params: z.unknown().optional(),
    result: z.unknown().optional(),
    error: z.object({
      code: z.number(),
      message: z.string(),
      data: z.unknown().optional(),
    }).optional(),
  }),
});

export const LspDestroyInput = z.string().uuid();

export const LspSubscribeInput = z.string().uuid();

export const LspMessageOutput = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({
    code: z.number(),
    message: z.string(),
    data: z.unknown().optional(),
  }).optional(),
});
```

- [ ] **Step 8: Create LSP router**

Create `src/server/modules/lilka/lsp/inbound/routers/lsp.router.ts`:

```typescript
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { LspManagerService } from '../../domain/services/lsp-manager.service';
import {
  LspDestroyInput,
  LspMessageOutput,
  LspSendInput,
  LspSessionOutput,
  LspSubscribeInput,
  StartLspInput,
} from '../dtos/lsp.dtos';
import { z } from 'zod';
import type { LspMessage } from '../../domain/types/lsp.types';

@Router()
export class LspRouter {
  constructor(private readonly lspManager: LspManagerService) {}

  @Query({ output: z.array(LspSessionOutput) })
  listSessions() {
    return this.lspManager.list();
  }

  @Mutation({ input: StartLspInput, output: LspSessionOutput })
  async startSession(@Input() data: { language: string; rootPath: string }) {
    return this.lspManager.start(data);
  }

  @Mutation({ input: LspSendInput })
  send(@Input() data: { sessionId: string; message: LspMessage }) {
    this.lspManager.send(data.sessionId, data.message);
  }

  @Mutation({ input: LspDestroyInput })
  destroySession(@Input() sessionId: string) {
    this.lspManager.destroy(sessionId);
  }

  @Subscription({ input: LspSubscribeInput, output: LspMessageOutput })
  async *subscribe(@Input() sessionId: string) {
    const buffer: LspMessage[] = [];
    let resolve: (() => void) | null = null;

    this.lspManager.onMessage(sessionId, (message) => {
      buffer.push(message);
      resolve?.();
    });

    const session = this.lspManager.list().find((s) => s.id === sessionId);
    while (session?.status === 'running') {
      if (buffer.length === 0) {
        await new Promise<void>((r) => { resolve = r; });
      }
      while (buffer.length > 0) {
        yield buffer.shift()!;
      }
    }
  }
}
```

- [ ] **Step 9: Create LSP module and register**

Create `src/server/modules/lilka/lsp/lsp.module.ts`:

```typescript
import { Module } from '@nestjs/common';
import { LspManagerService } from './domain/services/lsp-manager.service';
import { LspRouter } from './inbound/routers/lsp.router';

@Module({
  providers: [LspRouter, LspManagerService],
  exports: [LspManagerService],
})
export class LspModule {}
```

Edit `src/server/modules/lilka/app.module.ts` — add import and register:

```typescript
import { LspModule } from './lsp/lsp.module';

const DomainModules = [
  // ...existing modules...
  LspModule,
];
```

- [ ] **Step 10: Regenerate tRPC router and typecheck**

```bash
bun run trpc:generate && bun run typecheck
```

- [ ] **Step 11: Commit**

```bash
git add src/server/modules/lilka/lsp/ src/server/modules/lilka/app.module.ts test/lilka/integration/lsp/
git commit -m "feat(lsp): add LSP manager service with tRPC subscriptions"
```

---

## Phase 3: Code Client — Foundation

### Task 11: Scaffold code client entry point

**Files:**
- Create: `src/client/code/index.html`
- Create: `src/client/code/main.tsx`
- Create: `src/client/code/config.ts`
- Create: `src/client/code/vite.config.ts`

- [ ] **Step 1: Create index.html**

Create `src/client/code/index.html`:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Lilka Code</title>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body, #root { width: 100%; height: 100%; overflow: hidden; }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 2: Create config.ts**

Create `src/client/code/config.ts`:

```typescript
const TRPC_URL =
  typeof window !== 'undefined'
    ? (window as any).__env?.VITE_TRPC_URL || 'http://localhost:3000/trpc'
    : 'http://localhost:3000/trpc';

export const config = {
  trpcUrl: TRPC_URL,
} as const;
```

- [ ] **Step 3: Create main.tsx**

Create `src/client/code/main.tsx`:

```typescript
import React from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from '@/client/shared/contexts/AuthContext';
import { TRPCProvider } from '@/client/shared/service';
import '@/client/shared/tokens/tokens.css';

function App() {
  return (
    <div style={{ width: '100%', height: '100%', background: 'var(--surface-basis)', color: 'var(--on-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-family-base)' }}>
      <h1>Lilka Code — Scaffold</h1>
    </div>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(
  <React.StrictMode>
    <TRPCProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </TRPCProvider>
  </React.StrictMode>,
);
```

- [ ] **Step 4: Create vite.config.ts**

Create `src/client/code/vite.config.ts`:

```typescript
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client/code',
  plugins: [react({})],
  resolve: {
    alias: {
      '@/': path.resolve(__dirname, '../../../src/') + '/',
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/trpc': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../../../dist-code',
    emptyOutDir: true,
  },
});
```

- [ ] **Step 5: Add dev script to package.json**

Edit `package.json` — add script:

```json
"start:code:dev": "vite --config src/client/code/vite.config.ts"
```

- [ ] **Step 6: Verify it runs**

```bash
bun run start:code:dev
```

Open `http://localhost:5174` — should see "Lilka Code — Scaffold" on dark background.

- [ ] **Step 7: Commit**

```bash
git add src/client/code/ package.json
git commit -m "feat(code): scaffold code client entry point with Vite"
```

---

### Task 12: Create contexts and constants

**Files:**
- Create: `src/client/code/contexts/ProjectContext.tsx`
- Create: `src/client/code/contexts/EditorContext.tsx`
- Create: `src/client/code/contexts/TerminalContext.tsx`
- Create: `src/client/code/constants/keybindings.ts`
- Create: `src/client/code/constants/panel-defaults.ts`

- [ ] **Step 1: Create ProjectContext**

Create `src/client/code/contexts/ProjectContext.tsx`:

```typescript
import { createContext, useContext, useState, type ReactNode } from 'react';

interface ProjectContextValue {
  projectRoot: string;
  setProjectRoot: (path: string) => void;
  projectName: string;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projectRoot, setProjectRoot] = useState('');

  const projectName = projectRoot ? projectRoot.split('/').pop() || '' : '';

  return (
    <ProjectContext.Provider value={{ projectRoot, setProjectRoot, projectName }}>
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject must be used within ProjectProvider');
  return ctx;
}
```

- [ ] **Step 2: Create EditorContext**

Create `src/client/code/contexts/EditorContext.tsx`:

```typescript
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

export interface OpenFile {
  path: string;
  language: string;
  isDirty: boolean;
}

interface EditorContextValue {
  openFiles: OpenFile[];
  activeFilePath: string | null;
  openFile: (path: string) => void;
  closeFile: (path: string) => void;
  setActiveFile: (path: string) => void;
  markDirty: (path: string, dirty: boolean) => void;
}

const EditorContext = createContext<EditorContextValue | null>(null);

function detectLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'typescript', tsx: 'typescriptreact', js: 'javascript', jsx: 'javascriptreact',
    json: 'json', css: 'css', html: 'html', md: 'markdown', yaml: 'yaml', yml: 'yaml',
    py: 'python', rs: 'rust', go: 'go', sh: 'shell', bash: 'shell', zsh: 'shell',
  };
  return map[ext] || 'plaintext';
}

export function EditorProvider({ children }: { children: ReactNode }) {
  const [openFiles, setOpenFiles] = useState<OpenFile[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);

  const openFile = useCallback((path: string) => {
    setOpenFiles((prev) => {
      if (prev.some((f) => f.path === path)) return prev;
      return [...prev, { path, language: detectLanguage(path), isDirty: false }];
    });
    setActiveFilePath(path);
  }, []);

  const closeFile = useCallback((path: string) => {
    setOpenFiles((prev) => prev.filter((f) => f.path !== path));
    setActiveFilePath((prev) => prev === path ? null : prev);
  }, []);

  const setActiveFile = useCallback((path: string) => {
    setActiveFilePath(path);
  }, []);

  const markDirty = useCallback((path: string, dirty: boolean) => {
    setOpenFiles((prev) =>
      prev.map((f) => (f.path === path ? { ...f, isDirty: dirty } : f)),
    );
  }, []);

  return (
    <EditorContext.Provider value={{ openFiles, activeFilePath, openFile, closeFile, setActiveFile, markDirty }}>
      {children}
    </EditorContext.Provider>
  );
}

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used within EditorProvider');
  return ctx;
}
```

- [ ] **Step 3: Create TerminalContext**

Create `src/client/code/contexts/TerminalContext.tsx`:

```typescript
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

export interface TerminalSession {
  id: string;
  label: string;
}

interface TerminalContextValue {
  sessions: TerminalSession[];
  activeSessionId: string | null;
  addSession: (session: TerminalSession) => void;
  removeSession: (id: string) => void;
  setActiveSession: (id: string) => void;
}

const TerminalContext = createContext<TerminalContextValue | null>(null);

export function TerminalProvider({ children }: { children: ReactNode }) {
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const addSession = useCallback((session: TerminalSession) => {
    setSessions((prev) => [...prev, session]);
    setActiveSessionId(session.id);
  }, []);

  const removeSession = useCallback((id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    setActiveSessionId((prev) => (prev === id ? null : prev));
  }, []);

  const setActiveSession = useCallback((id: string) => {
    setActiveSessionId(id);
  }, []);

  return (
    <TerminalContext.Provider value={{ sessions, activeSessionId, addSession, removeSession, setActiveSession }}>
      {children}
    </TerminalContext.Provider>
  );
}

export function useTerminalContext() {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error('useTerminalContext must be used within TerminalProvider');
  return ctx;
}
```

- [ ] **Step 4: Create keybindings**

Create `src/client/code/constants/keybindings.ts`:

```typescript
export interface Keybinding {
  key: string;
  action: string;
  label: string;
}

export const DEFAULT_KEYBINDINGS: Keybinding[] = [
  { key: 'ctrl+b', action: 'toggleLeftSidebar', label: 'Toggle Left Sidebar' },
  { key: 'ctrl+`', action: 'toggleTerminal', label: 'Toggle Terminal' },
  { key: 'ctrl+j', action: 'toggleBottomPanel', label: 'Toggle Bottom Panel' },
  { key: 'ctrl+shift+e', action: 'focusFileExplorer', label: 'Focus File Explorer' },
  { key: 'ctrl+shift+f', action: 'focusSearch', label: 'Project Search' },
  { key: 'ctrl+p', action: 'quickOpen', label: 'Quick File Open' },
  { key: 'ctrl+w', action: 'closeActiveTab', label: 'Close Active Tab' },
  { key: 'ctrl+tab', action: 'nextTab', label: 'Next Tab' },
  { key: 'ctrl+shift+tab', action: 'prevTab', label: 'Previous Tab' },
  { key: 'ctrl+l', action: 'focusChat', label: 'Focus Chat Input' },
  { key: 'ctrl+s', action: 'saveFile', label: 'Save File' },
];
```

- [ ] **Step 5: Create panel defaults**

Create `src/client/code/constants/panel-defaults.ts`:

```typescript
export const PANEL_DEFAULTS = {
  activityBar: { width: 48 },
  leftSidebar: { width: 220, minWidth: 150, maxWidth: 500, visible: true },
  rightSidebar: { width: 320, minWidth: 250, maxWidth: 600, visible: true },
  bottomPanel: { height: 160, minHeight: 100, maxHeight: 500, visible: true },
  statusBar: { height: 24 },
} as const;
```

- [ ] **Step 6: Commit**

```bash
git add src/client/code/contexts/ src/client/code/constants/
git commit -m "feat(code): add contexts (Project, Editor, Terminal) and constants"
```

---

### Task 13: Create IDELayout template with allotment

**Files:**
- Create: `src/client/code/components/templates/IDELayout/IDELayout.tsx`
- Create: `src/client/code/components/templates/IDELayout/IDELayout.css`
- Create: `src/client/code/hooks/usePanelLayout.ts`
- Create: `src/client/code/hooks/useActivityBar.ts`

- [ ] **Step 1: Install allotment**

```bash
bun add allotment
```

- [ ] **Step 2: Create usePanelLayout hook**

Create `src/client/code/hooks/usePanelLayout.ts`:

```typescript
import { useCallback, useState } from 'react';
import { PANEL_DEFAULTS } from '../constants/panel-defaults';

export interface PanelVisibility {
  leftSidebar: boolean;
  rightSidebar: boolean;
  bottomPanel: boolean;
}

export function usePanelLayout() {
  const [visibility, setVisibility] = useState<PanelVisibility>({
    leftSidebar: PANEL_DEFAULTS.leftSidebar.visible,
    rightSidebar: PANEL_DEFAULTS.rightSidebar.visible,
    bottomPanel: PANEL_DEFAULTS.bottomPanel.visible,
  });

  const toggleLeftSidebar = useCallback(() => {
    setVisibility((prev) => ({ ...prev, leftSidebar: !prev.leftSidebar }));
  }, []);

  const toggleRightSidebar = useCallback(() => {
    setVisibility((prev) => ({ ...prev, rightSidebar: !prev.rightSidebar }));
  }, []);

  const toggleBottomPanel = useCallback(() => {
    setVisibility((prev) => ({ ...prev, bottomPanel: !prev.bottomPanel }));
  }, []);

  return { visibility, toggleLeftSidebar, toggleRightSidebar, toggleBottomPanel };
}
```

- [ ] **Step 3: Create useActivityBar hook**

Create `src/client/code/hooks/useActivityBar.ts`:

```typescript
import { useCallback, useState } from 'react';

export type ActivityPanel = 'files' | 'search' | 'agents' | 'agencies' | 'skills';

export function useActivityBar() {
  const [activePanel, setActivePanel] = useState<ActivityPanel>('files');

  const switchPanel = useCallback((panel: ActivityPanel) => {
    setActivePanel(panel);
  }, []);

  return { activePanel, switchPanel };
}
```

- [ ] **Step 4: Create IDELayout.css**

Create `src/client/code/components/templates/IDELayout/IDELayout.css`:

```css
.ide-layout {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--surface-basis);
  color: var(--on-surface);
  font-family: var(--font-family-base);
  font-size: var(--text-sm);
}

.ide-layout__title-bar {
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--spacing-4);
  background: var(--surface-container-lowest);
  border-bottom: 1px solid var(--outline-variant);
  flex-shrink: 0;
}

.ide-layout__title-bar__brand {
  display: flex;
  align-items: center;
  gap: var(--spacing-3);
}

.ide-layout__title-bar__brand-name {
  font-weight: 600;
  color: var(--on-primary-container);
}

.ide-layout__title-bar__project {
  color: var(--on-surface-variant);
}

.ide-layout__body {
  flex: 1;
  display: flex;
  overflow: hidden;
}

.ide-layout__activity-bar {
  width: 48px;
  flex-shrink: 0;
}

.ide-layout__main {
  flex: 1;
  min-width: 0;
}

.ide-layout__status-bar {
  height: 24px;
  flex-shrink: 0;
}
```

- [ ] **Step 5: Create IDELayout component**

Create `src/client/code/components/templates/IDELayout/IDELayout.tsx`:

```typescript
import { Allotment } from 'allotment';
import 'allotment/dist/style.css';
import type { ReactNode } from 'react';
import type { PanelVisibility } from '../../../hooks/usePanelLayout';
import './IDELayout.css';

interface IDELayoutProps {
  titleBar: ReactNode;
  activityBar: ReactNode;
  leftSidebar: ReactNode;
  editor: ReactNode;
  bottomPanel: ReactNode;
  rightSidebar: ReactNode;
  statusBar: ReactNode;
  visibility: PanelVisibility;
}

export function IDELayout({
  titleBar,
  activityBar,
  leftSidebar,
  editor,
  bottomPanel,
  rightSidebar,
  statusBar,
  visibility,
}: IDELayoutProps) {
  return (
    <div className="ide-layout">
      {titleBar}

      <div className="ide-layout__body">
        <div className="ide-layout__activity-bar">{activityBar}</div>

        <Allotment proportionalLayout={false}>
          {visibility.leftSidebar && (
            <Allotment.Pane preferredSize={220} minSize={150} maxSize={500}>
              {leftSidebar}
            </Allotment.Pane>
          )}

          <Allotment.Pane>
            <Allotment vertical proportionalLayout={false}>
              <Allotment.Pane>{editor}</Allotment.Pane>

              {visibility.bottomPanel && (
                <Allotment.Pane preferredSize={160} minSize={100} maxSize={500}>
                  {bottomPanel}
                </Allotment.Pane>
              )}
            </Allotment>
          </Allotment.Pane>

          {visibility.rightSidebar && (
            <Allotment.Pane preferredSize={320} minSize={250} maxSize={600}>
              {rightSidebar}
            </Allotment.Pane>
          )}
        </Allotment>
      </div>

      <div className="ide-layout__status-bar">{statusBar}</div>
    </div>
  );
}
```

- [ ] **Step 6: Commit**

```bash
git add src/client/code/components/templates/ src/client/code/hooks/
git commit -m "feat(code): add IDELayout template with allotment split panes"
```

---

### Task 14: Create ActivityBar and StatusBar organisms

**Files:**
- Create: `src/client/code/components/organisms/ActivityBar/ActivityBar.tsx`
- Create: `src/client/code/components/organisms/ActivityBar/ActivityBar.css`
- Create: `src/client/code/components/organisms/StatusBar/StatusBar.tsx`
- Create: `src/client/code/components/organisms/StatusBar/StatusBar.css`
- Create: `src/client/code/components/atoms/ActivityBarIcon/ActivityBarIcon.tsx`
- Create: `src/client/code/components/atoms/ActivityBarIcon/ActivityBarIcon.css`

- [ ] **Step 1: Create ActivityBarIcon atom**

Create `src/client/code/components/atoms/ActivityBarIcon/ActivityBarIcon.tsx`:

```typescript
import { Icon } from '@/client/shared/components/atoms/Icon';
import type { ReactNode } from 'react';
import './ActivityBarIcon.css';

interface ActivityBarIconProps {
  icon: ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
}

export function ActivityBarIcon({ icon, label, isActive, onClick }: ActivityBarIconProps) {
  return (
    <button
      className={`activity-bar-icon ${isActive ? 'activity-bar-icon--active' : ''}`}
      onClick={onClick}
      title={label}
      type="button"
    >
      {icon}
    </button>
  );
}
```

Create `src/client/code/components/atoms/ActivityBarIcon/ActivityBarIcon.css`:

```css
.activity-bar-icon {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  border: none;
  background: transparent;
  color: var(--on-surface-variant);
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
  font-size: 18px;
}

.activity-bar-icon:hover {
  background: var(--surface-container-high);
  color: var(--on-surface);
}

.activity-bar-icon--active {
  background: var(--surface-container-highest);
  color: var(--on-primary-container);
}
```

- [ ] **Step 2: Create ActivityBar organism**

Create `src/client/code/components/organisms/ActivityBar/ActivityBar.tsx`:

```typescript
import { ActivityBarIcon } from '../../atoms/ActivityBarIcon/ActivityBarIcon';
import type { ActivityPanel } from '../../../hooks/useActivityBar';
import './ActivityBar.css';

interface ActivityBarProps {
  activePanel: ActivityPanel;
  onPanelChange: (panel: ActivityPanel) => void;
  onSettingsClick: () => void;
}

const PANELS: Array<{ id: ActivityPanel; icon: string; label: string }> = [
  { id: 'files', icon: '📁', label: 'Explorer' },
  { id: 'search', icon: '🔍', label: 'Search' },
  { id: 'agents', icon: '🤖', label: 'Agents' },
  { id: 'agencies', icon: '🏢', label: 'Agencies' },
  { id: 'skills', icon: '⚡', label: 'Skills' },
];

export function ActivityBar({ activePanel, onPanelChange, onSettingsClick }: ActivityBarProps) {
  return (
    <div className="activity-bar">
      <div className="activity-bar__top">
        {PANELS.map((panel) => (
          <ActivityBarIcon
            key={panel.id}
            icon={<span>{panel.icon}</span>}
            label={panel.label}
            isActive={activePanel === panel.id}
            onClick={() => onPanelChange(panel.id)}
          />
        ))}
      </div>
      <div className="activity-bar__bottom">
        <ActivityBarIcon
          icon={<span>⚙</span>}
          label="Settings"
          isActive={false}
          onClick={onSettingsClick}
        />
      </div>
    </div>
  );
}
```

Create `src/client/code/components/organisms/ActivityBar/ActivityBar.css`:

```css
.activity-bar {
  width: 48px;
  height: 100%;
  background: var(--surface-container-lowest);
  border-right: 1px solid var(--outline-variant);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--spacing-2) 0;
}

.activity-bar__top {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-1);
  flex: 1;
}

.activity-bar__bottom {
  margin-bottom: var(--spacing-2);
}
```

- [ ] **Step 3: Create StatusBar organism**

Create `src/client/code/components/organisms/StatusBar/StatusBar.tsx`:

```typescript
import './StatusBar.css';

interface StatusBarProps {
  projectName: string;
  language: string;
  cursorPosition: { line: number; col: number } | null;
  agentStatus: 'idle' | 'thinking' | 'executing';
}

export function StatusBar({ projectName, language, cursorPosition, agentStatus }: StatusBarProps) {
  return (
    <div className="status-bar">
      <div className="status-bar__left">
        <span className="status-bar__item">📁 {projectName || 'No project'}</span>
        {language && <span className="status-bar__item">{language}</span>}
        <span className="status-bar__item">UTF-8</span>
      </div>
      <div className="status-bar__right">
        <span className={`status-bar__item status-bar__agent--${agentStatus}`}>
          {agentStatus === 'idle' ? '● Agent: idle' : agentStatus === 'thinking' ? '◉ Agent: thinking...' : '◉ Agent: executing...'}
        </span>
        {cursorPosition && (
          <span className="status-bar__item">
            Ln {cursorPosition.line}, Col {cursorPosition.col}
          </span>
        )}
      </div>
    </div>
  );
}
```

Create `src/client/code/components/organisms/StatusBar/StatusBar.css`:

```css
.status-bar {
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--spacing-4);
  background: var(--surface-container-lowest);
  border-top: 1px solid var(--outline-variant);
  font-size: 11px;
  color: var(--on-surface-variant);
}

.status-bar__left,
.status-bar__right {
  display: flex;
  gap: var(--spacing-4);
}

.status-bar__item {
  white-space: nowrap;
}

.status-bar__agent--idle {
  color: var(--success);
}

.status-bar__agent--thinking,
.status-bar__agent--executing {
  color: var(--warning);
}
```

- [ ] **Step 4: Commit**

```bash
git add src/client/code/components/
git commit -m "feat(code): add ActivityBar and StatusBar organisms"
```

---

### Task 15: Wire up Workspace page with all providers and layout

**Files:**
- Create: `src/client/code/components/pages/Workspace/Workspace.tsx`
- Modify: `src/client/code/main.tsx`

- [ ] **Step 1: Create Workspace page**

Create `src/client/code/components/pages/Workspace/Workspace.tsx`:

```typescript
import { IDELayout } from '../../templates/IDELayout/IDELayout';
import { ActivityBar } from '../../organisms/ActivityBar/ActivityBar';
import { StatusBar } from '../../organisms/StatusBar/StatusBar';
import { usePanelLayout } from '../../../hooks/usePanelLayout';
import { useActivityBar } from '../../../hooks/useActivityBar';
import { useProject } from '../../../contexts/ProjectContext';

export function Workspace() {
  const { visibility, toggleLeftSidebar, toggleRightSidebar, toggleBottomPanel } = usePanelLayout();
  const { activePanel, switchPanel } = useActivityBar();
  const { projectName } = useProject();

  return (
    <IDELayout
      visibility={visibility}
      titleBar={
        <div className="ide-layout__title-bar">
          <div className="ide-layout__title-bar__brand">
            <span className="ide-layout__title-bar__brand-name">⬡ Lilka Code</span>
            <span className="ide-layout__title-bar__project">{projectName}</span>
          </div>
        </div>
      }
      activityBar={
        <ActivityBar
          activePanel={activePanel}
          onPanelChange={switchPanel}
          onSettingsClick={() => {}}
        />
      }
      leftSidebar={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)' }}>
          Left Sidebar — {activePanel}
        </div>
      }
      editor={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          Editor Area (Monaco will go here)
        </div>
      }
      bottomPanel={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)' }}>
          Bottom Panel (Terminal will go here)
        </div>
      }
      rightSidebar={
        <div style={{ padding: 16, color: 'var(--on-surface-variant)' }}>
          Chat Panel (will go here)
        </div>
      }
      statusBar={
        <StatusBar
          projectName={projectName}
          language=""
          cursorPosition={null}
          agentStatus="idle"
        />
      }
    />
  );
}
```

- [ ] **Step 2: Update main.tsx to use Workspace and providers**

Edit `src/client/code/main.tsx`:

```typescript
import React from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from '@/client/shared/contexts/AuthContext';
import { TRPCProvider } from '@/client/shared/service';
import { ProjectProvider } from './contexts/ProjectContext';
import { EditorProvider } from './contexts/EditorContext';
import { TerminalProvider } from './contexts/TerminalContext';
import { Workspace } from './components/pages/Workspace/Workspace';
import '@/client/shared/tokens/tokens.css';

const root = createRoot(document.getElementById('root')!);
root.render(
  <React.StrictMode>
    <TRPCProvider>
      <AuthProvider>
        <ProjectProvider>
          <EditorProvider>
            <TerminalProvider>
              <Workspace />
            </TerminalProvider>
          </EditorProvider>
        </ProjectProvider>
      </AuthProvider>
    </TRPCProvider>
  </React.StrictMode>,
);
```

- [ ] **Step 3: Verify it runs**

```bash
bun run start:code:dev
```

Open `http://localhost:5174` — should see full IDE layout with activity bar, placeholders for all panels, and status bar.

- [ ] **Step 4: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): wire Workspace page with providers and IDELayout"
```

---

## Phase 4: Code Client — Editor

### Task 16: Integrate Monaco Editor

**Files:**
- Create: `src/client/code/hooks/useMonacoEditor.ts`
- Create: `src/client/code/hooks/useEditorTabs.ts`
- Create: `src/client/code/components/organisms/EditorArea/MonacoEditor.tsx`
- Create: `src/client/code/components/organisms/EditorArea/TabBar.tsx`
- Create: `src/client/code/components/organisms/EditorArea/TabBar.css`
- Create: `src/client/code/components/organisms/EditorArea/EditorArea.tsx`
- Create: `src/client/code/components/organisms/EditorArea/EditorArea.css`

- [ ] **Step 1: Install Monaco dependencies**

```bash
bun add monaco-editor
```

- [ ] **Step 2: Create useEditorTabs hook**

Create `src/client/code/hooks/useEditorTabs.ts`:

```typescript
import { useEditor } from '../contexts/EditorContext';

export function useEditorTabs() {
  const { openFiles, activeFilePath, openFile, closeFile, setActiveFile, markDirty } = useEditor();

  const closeOtherTabs = (keepPath: string) => {
    for (const file of openFiles) {
      if (file.path !== keepPath) closeFile(file.path);
    }
  };

  const closeAllTabs = () => {
    for (const file of openFiles) {
      closeFile(file.path);
    }
  };

  return { openFiles, activeFilePath, openFile, closeFile, setActiveFile, markDirty, closeOtherTabs, closeAllTabs };
}
```

- [ ] **Step 3: Create useMonacoEditor hook**

Create `src/client/code/hooks/useMonacoEditor.ts`:

```typescript
import { useCallback, useEffect, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';

interface UseMonacoEditorOptions {
  onCursorChange?: (line: number, col: number) => void;
  onContentChange?: (path: string, content: string) => void;
}

export function useMonacoEditor(options: UseMonacoEditorOptions = {}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelsRef = useRef<Map<string, monaco.editor.ITextModel>>(new Map());
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;

    const editor = monaco.editor.create(containerRef.current, {
      theme: 'vs-dark',
      automaticLayout: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderWhitespace: 'selection',
      tabSize: 2,
      lineNumbers: 'on',
      wordWrap: 'off',
      cursorBlinking: 'smooth',
      smoothScrolling: true,
      padding: { top: 8, bottom: 8 },
    });

    editor.onDidChangeCursorPosition((e) => {
      options.onCursorChange?.(e.position.lineNumber, e.position.column);
    });

    editorRef.current = editor;
    setIsReady(true);

    return () => {
      editor.dispose();
      for (const model of modelsRef.current.values()) {
        model.dispose();
      }
      modelsRef.current.clear();
    };
  }, []);

  const openFile = useCallback((path: string, content: string, language: string) => {
    if (!editorRef.current) return;

    let model = modelsRef.current.get(path);
    if (!model) {
      const uri = monaco.Uri.file(path);
      model = monaco.editor.createModel(content, language, uri);
      model.onDidChangeContent(() => {
        options.onContentChange?.(path, model!.getValue());
      });
      modelsRef.current.set(path, model);
    }

    editorRef.current.setModel(model);
  }, [options.onContentChange]);

  const closeFile = useCallback((path: string) => {
    const model = modelsRef.current.get(path);
    if (model) {
      model.dispose();
      modelsRef.current.delete(path);
    }
  }, []);

  const getContent = useCallback((path: string): string | null => {
    return modelsRef.current.get(path)?.getValue() ?? null;
  }, []);

  return { containerRef, editorRef, isReady, openFile, closeFile, getContent };
}
```

- [ ] **Step 4: Create TabBar molecule**

Create `src/client/code/components/organisms/EditorArea/TabBar.tsx`:

```typescript
import type { OpenFile } from '../../../contexts/EditorContext';
import './TabBar.css';

interface TabBarProps {
  tabs: OpenFile[];
  activeFilePath: string | null;
  onTabClick: (path: string) => void;
  onTabClose: (path: string) => void;
}

export function TabBar({ tabs, activeFilePath, onTabClick, onTabClose }: TabBarProps) {
  return (
    <div className="tab-bar">
      {tabs.map((tab) => (
        <button
          key={tab.path}
          type="button"
          className={`tab-bar__tab ${tab.path === activeFilePath ? 'tab-bar__tab--active' : ''}`}
          onClick={() => onTabClick(tab.path)}
        >
          <span className="tab-bar__tab-name">
            {tab.isDirty && <span className="tab-bar__dot">●</span>}
            {tab.path.split('/').pop()}
          </span>
          <button
            type="button"
            className="tab-bar__close"
            onClick={(e) => { e.stopPropagation(); onTabClose(tab.path); }}
          >
            ×
          </button>
        </button>
      ))}
    </div>
  );
}
```

Create `src/client/code/components/organisms/EditorArea/TabBar.css`:

```css
.tab-bar {
  display: flex;
  background: var(--surface-container-lowest);
  border-bottom: 1px solid var(--outline-variant);
  height: 36px;
  overflow-x: auto;
  scrollbar-width: none;
}

.tab-bar::-webkit-scrollbar { display: none; }

.tab-bar__tab {
  display: flex;
  align-items: center;
  gap: var(--spacing-2);
  padding: 0 var(--spacing-4);
  border: none;
  border-right: 1px solid var(--outline-variant);
  background: transparent;
  color: var(--on-surface-variant);
  cursor: pointer;
  font-size: var(--text-xs);
  font-family: var(--font-family-base);
  white-space: nowrap;
  transition: background var(--transition-fast);
}

.tab-bar__tab:hover { background: var(--surface-container-low); }

.tab-bar__tab--active {
  background: var(--surface-container);
  color: var(--on-surface);
  border-top: 2px solid var(--on-primary-container);
}

.tab-bar__dot { color: var(--warning); margin-right: 4px; }

.tab-bar__close {
  background: none;
  border: none;
  color: var(--on-surface-variant);
  cursor: pointer;
  font-size: 14px;
  padding: 0 2px;
  border-radius: 2px;
  opacity: 0.5;
}

.tab-bar__close:hover { opacity: 1; background: var(--surface-container-high); }
```

- [ ] **Step 5: Create EditorArea organism**

Create `src/client/code/components/organisms/EditorArea/EditorArea.tsx`:

```typescript
import { useCallback, useEffect, useState } from 'react';
import { trpc } from '@/client/shared/service';
import { useEditorTabs } from '../../../hooks/useEditorTabs';
import { useMonacoEditor } from '../../../hooks/useMonacoEditor';
import { TabBar } from './TabBar';
import './EditorArea.css';

interface EditorAreaProps {
  onCursorChange?: (line: number, col: number) => void;
}

export function EditorArea({ onCursorChange }: EditorAreaProps) {
  const { openFiles, activeFilePath, setActiveFile, closeFile, markDirty } = useEditorTabs();
  const readFile = trpc.filesystemRouter.readFile.useQuery;

  const onContentChange = useCallback((path: string) => {
    markDirty(path, true);
  }, [markDirty]);

  const { containerRef, openFile: monacoOpen, closeFile: monacoClose, getContent } = useMonacoEditor({
    onCursorChange,
    onContentChange,
  });

  const writeFileMutation = trpc.filesystemRouter.writeFile.useMutation();

  // When active file changes, switch Monaco model
  useEffect(() => {
    if (!activeFilePath) return;

    const file = openFiles.find((f) => f.path === activeFilePath);
    if (!file) return;

    // Check if model already exists (previously opened)
    const existingContent = getContent(activeFilePath);
    if (existingContent !== null) {
      monacoOpen(activeFilePath, existingContent, file.language);
      return;
    }

    // Fetch file content from server
    // This is simplified — in production, use a query hook
    fetch(`/trpc/filesystemRouter.readFile?input=${encodeURIComponent(JSON.stringify(activeFilePath))}`)
      .then((res) => res.json())
      .then((data) => {
        const content = data?.result?.data ?? '';
        monacoOpen(activeFilePath, content, file.language);
      });
  }, [activeFilePath]);

  const handleCloseTab = useCallback((path: string) => {
    monacoClose(path);
    closeFile(path);
  }, [closeFile, monacoClose]);

  return (
    <div className="editor-area">
      <TabBar
        tabs={openFiles}
        activeFilePath={activeFilePath}
        onTabClick={setActiveFile}
        onTabClose={handleCloseTab}
      />
      <div className="editor-area__monaco" ref={containerRef} />
      {openFiles.length === 0 && (
        <div className="editor-area__empty">
          <p>Open a file from the explorer to start editing</p>
          <p className="editor-area__shortcut">Ctrl+P to quick open</p>
        </div>
      )}
    </div>
  );
}
```

Create `src/client/code/components/organisms/EditorArea/EditorArea.css`:

```css
.editor-area {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--surface-container);
}

.editor-area__monaco {
  flex: 1;
  min-height: 0;
}

.editor-area__empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--spacing-2);
  color: var(--on-surface-variant);
  font-size: var(--text-sm);
}

.editor-area__shortcut {
  font-size: var(--text-xs);
  color: var(--on-surface-variant);
  opacity: 0.6;
}
```

- [ ] **Step 6: Configure Monaco workers for Vite**

Edit `src/client/code/vite.config.ts` — add Monaco worker configuration:

```typescript
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client/code',
  plugins: [react({})],
  resolve: {
    alias: {
      '@/': path.resolve(__dirname, '../../../src/') + '/',
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/trpc': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../../../dist-code',
    emptyOutDir: true,
  },
  optimizeDeps: {
    include: ['monaco-editor'],
  },
});
```

- [ ] **Step 7: Verify Monaco loads**

```bash
bun run start:code:dev
```

Open `http://localhost:5174` — editor area should render with Monaco. Test by opening a file.

- [ ] **Step 8: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): integrate Monaco Editor with multi-tab support"
```

---

## Phase 5: Code Client — Terminal

### Task 17: Integrate xterm.js terminal

**Files:**
- Create: `src/client/code/hooks/useTerminal.ts`
- Create: `src/client/code/components/organisms/BottomPanel/TerminalPanel.tsx`
- Create: `src/client/code/components/organisms/BottomPanel/BottomPanel.tsx`
- Create: `src/client/code/components/organisms/BottomPanel/BottomPanel.css`

- [ ] **Step 1: Install xterm dependencies**

```bash
bun add @xterm/xterm @xterm/addon-fit @xterm/addon-web-links
```

- [ ] **Step 2: Create useTerminal hook**

Create `src/client/code/hooks/useTerminal.ts`:

```typescript
import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { trpc } from '@/client/shared/service';

interface UseTerminalOptions {
  sessionId: string | null;
}

export function useTerminal({ sessionId }: UseTerminalOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);

  const writeMutation = trpc.terminalRouter.write.useMutation();
  const resizeMutation = trpc.terminalRouter.resize.useMutation();

  // Subscribe to terminal output
  trpc.terminalRouter.subscribe.useSubscription(sessionId ?? '', {
    enabled: !!sessionId,
    onData: (data) => {
      terminalRef.current?.write(data.data);
    },
  });

  useEffect(() => {
    if (!containerRef.current || !sessionId) return;

    const terminal = new Terminal({
      theme: {
        background: '#11111b',
        foreground: '#cdd6f4',
        cursor: '#f5e0dc',
        selectionBackground: '#585b7066',
      },
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      fontSize: 13,
      cursorBlink: true,
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.loadAddon(new WebLinksAddon());

    terminal.open(containerRef.current);
    fitAddon.fit();

    terminal.onData((data) => {
      writeMutation.mutate({ sessionId, data });
    });

    terminal.onResize(({ cols, rows }) => {
      resizeMutation.mutate({ sessionId, cols, rows });
    });

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      terminal.dispose();
    };
  }, [sessionId]);

  return { containerRef };
}
```

- [ ] **Step 3: Create TerminalPanel**

Create `src/client/code/components/organisms/BottomPanel/TerminalPanel.tsx`:

```typescript
import { useTerminal } from '../../../hooks/useTerminal';

interface TerminalPanelProps {
  sessionId: string | null;
}

export function TerminalPanel({ sessionId }: TerminalPanelProps) {
  const { containerRef } = useTerminal({ sessionId });

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', background: '#11111b' }}
    />
  );
}
```

- [ ] **Step 4: Create BottomPanel organism**

Create `src/client/code/components/organisms/BottomPanel/BottomPanel.tsx`:

```typescript
import { useCallback, useEffect } from 'react';
import { trpc } from '@/client/shared/service';
import { useProject } from '../../../contexts/ProjectContext';
import { useTerminalContext } from '../../../contexts/TerminalContext';
import { TerminalPanel } from './TerminalPanel';
import './BottomPanel.css';

export function BottomPanel() {
  const { sessions, activeSessionId, addSession, removeSession, setActiveSession } = useTerminalContext();
  const { projectRoot } = useProject();
  const createSessionMutation = trpc.terminalRouter.createSession.useMutation();
  const destroySessionMutation = trpc.terminalRouter.destroySession.useMutation();

  const createTerminal = useCallback(async () => {
    const session = await createSessionMutation.mutateAsync({
      cols: 80,
      rows: 24,
      cwd: projectRoot || process.env.HOME || '/tmp',
    });
    addSession({ id: session.id, label: `Terminal ${sessions.length + 1}` });
  }, [projectRoot, sessions.length, createSessionMutation, addSession]);

  const closeTerminal = useCallback(async (id: string) => {
    await destroySessionMutation.mutateAsync(id);
    removeSession(id);
  }, [destroySessionMutation, removeSession]);

  // Auto-create first terminal
  useEffect(() => {
    if (sessions.length === 0 && projectRoot) {
      createTerminal();
    }
  }, [projectRoot]);

  return (
    <div className="bottom-panel">
      <div className="bottom-panel__tabs">
        {sessions.map((session) => (
          <button
            key={session.id}
            type="button"
            className={`bottom-panel__tab ${session.id === activeSessionId ? 'bottom-panel__tab--active' : ''}`}
            onClick={() => setActiveSession(session.id)}
          >
            {session.label}
            <span
              className="bottom-panel__tab-close"
              onClick={(e) => { e.stopPropagation(); closeTerminal(session.id); }}
            >
              ×
            </span>
          </button>
        ))}
        <button type="button" className="bottom-panel__tab-add" onClick={createTerminal}>+</button>
      </div>
      <div className="bottom-panel__content">
        <TerminalPanel sessionId={activeSessionId} />
      </div>
    </div>
  );
}
```

Create `src/client/code/components/organisms/BottomPanel/BottomPanel.css`:

```css
.bottom-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--surface-container-lowest);
}

.bottom-panel__tabs {
  display: flex;
  border-bottom: 1px solid var(--outline-variant);
  background: var(--surface-container-lowest);
}

.bottom-panel__tab {
  display: flex;
  align-items: center;
  gap: var(--spacing-2);
  padding: var(--spacing-1-5) var(--spacing-4);
  border: none;
  background: transparent;
  color: var(--on-surface-variant);
  cursor: pointer;
  font-size: 11px;
  font-family: var(--font-family-base);
}

.bottom-panel__tab--active {
  color: var(--on-surface);
  border-bottom: 2px solid var(--on-primary-container);
}

.bottom-panel__tab-close {
  opacity: 0.5;
  cursor: pointer;
}

.bottom-panel__tab-close:hover { opacity: 1; }

.bottom-panel__tab-add {
  padding: var(--spacing-1-5) var(--spacing-3);
  border: none;
  background: transparent;
  color: var(--on-surface-variant);
  cursor: pointer;
  font-size: 14px;
}

.bottom-panel__content {
  flex: 1;
  min-height: 0;
}
```

- [ ] **Step 5: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): integrate xterm.js terminal with PTY backend"
```

---

## Phase 6: Code Client — File Explorer

### Task 18: Build FileExplorer sidebar panel

**Files:**
- Create: `src/client/code/hooks/useFileTree.ts`
- Create: `src/client/code/components/molecules/FileTreeNode/FileTreeNode.tsx`
- Create: `src/client/code/components/molecules/FileTreeNode/FileTreeNode.css`
- Create: `src/client/code/components/organisms/LeftSidebar/FileExplorer/FileExplorer.tsx`
- Create: `src/client/code/components/organisms/LeftSidebar/FileExplorer/FileExplorer.css`
- Create: `src/client/code/components/organisms/LeftSidebar/LeftSidebar.tsx`

- [ ] **Step 1: Create useFileTree hook**

Create `src/client/code/hooks/useFileTree.ts`:

```typescript
import { useCallback, useState } from 'react';
import { trpc } from '@/client/shared/service';

export interface FileNode {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
  isExpanded?: boolean;
  isLoading?: boolean;
}

export function useFileTree(rootPath: string) {
  const [tree, setTree] = useState<FileNode[]>([]);
  const listDir = trpc.filesystemRouter.listDirectory.useQuery;

  const loadDirectory = useCallback(async (dirPath: string): Promise<FileNode[]> => {
    const response = await fetch(
      `/trpc/filesystemRouter.listDirectory?input=${encodeURIComponent(JSON.stringify(dirPath))}`,
    );
    const data = await response.json();
    const entries = data?.result?.data ?? [];
    return entries.map((entry: { name: string; isDirectory: boolean }) => ({
      name: entry.name,
      path: `${dirPath}/${entry.name}`,
      isDirectory: entry.isDirectory,
      children: entry.isDirectory ? undefined : undefined,
      isExpanded: false,
    }));
  }, []);

  const loadRoot = useCallback(async () => {
    if (!rootPath) return;
    const nodes = await loadDirectory(rootPath);
    setTree(nodes);
  }, [rootPath, loadDirectory]);

  const toggleDirectory = useCallback(async (nodePath: string) => {
    const updateNode = (nodes: FileNode[]): FileNode[] =>
      nodes.map((node) => {
        if (node.path === nodePath) {
          if (node.isExpanded) {
            return { ...node, isExpanded: false };
          }
          return { ...node, isExpanded: true, isLoading: true };
        }
        if (node.children) {
          return { ...node, children: updateNode(node.children) };
        }
        return node;
      });

    setTree((prev) => updateNode(prev));

    // Load children
    const children = await loadDirectory(nodePath);
    setTree((prev) => {
      const setChildren = (nodes: FileNode[]): FileNode[] =>
        nodes.map((node) => {
          if (node.path === nodePath) {
            return { ...node, children, isLoading: false };
          }
          if (node.children) {
            return { ...node, children: setChildren(node.children) };
          }
          return node;
        });
      return setChildren(prev);
    });
  }, [loadDirectory]);

  return { tree, loadRoot, toggleDirectory };
}
```

- [ ] **Step 2: Create FileTreeNode molecule**

Create `src/client/code/components/molecules/FileTreeNode/FileTreeNode.tsx`:

```typescript
import type { FileNode } from '../../../hooks/useFileTree';
import './FileTreeNode.css';

interface FileTreeNodeProps {
  node: FileNode;
  depth: number;
  onFileClick: (path: string) => void;
  onDirectoryToggle: (path: string) => void;
}

export function FileTreeNode({ node, depth, onFileClick, onDirectoryToggle }: FileTreeNodeProps) {
  const paddingLeft = 12 + depth * 16;

  return (
    <>
      <button
        type="button"
        className="file-tree-node"
        style={{ paddingLeft }}
        onClick={() => node.isDirectory ? onDirectoryToggle(node.path) : onFileClick(node.path)}
      >
        <span className="file-tree-node__icon">
          {node.isDirectory ? (node.isExpanded ? '📂' : '📁') : '📄'}
        </span>
        <span className="file-tree-node__name">{node.name}</span>
      </button>
      {node.isDirectory && node.isExpanded && node.children?.map((child) => (
        <FileTreeNode
          key={child.path}
          node={child}
          depth={depth + 1}
          onFileClick={onFileClick}
          onDirectoryToggle={onDirectoryToggle}
        />
      ))}
    </>
  );
}
```

Create `src/client/code/components/molecules/FileTreeNode/FileTreeNode.css`:

```css
.file-tree-node {
  display: flex;
  align-items: center;
  gap: var(--spacing-2);
  width: 100%;
  padding: 3px 0;
  border: none;
  background: transparent;
  color: var(--on-surface);
  cursor: pointer;
  font-size: var(--text-xs);
  font-family: var(--font-family-base);
  text-align: left;
}

.file-tree-node:hover {
  background: var(--surface-container-high);
}

.file-tree-node__icon {
  font-size: 14px;
  flex-shrink: 0;
}

.file-tree-node__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

- [ ] **Step 3: Create FileExplorer organism**

Create `src/client/code/components/organisms/LeftSidebar/FileExplorer/FileExplorer.tsx`:

```typescript
import { useEffect } from 'react';
import { useProject } from '../../../../contexts/ProjectContext';
import { useEditor } from '../../../../contexts/EditorContext';
import { useFileTree } from '../../../../hooks/useFileTree';
import { FileTreeNode } from '../../../molecules/FileTreeNode/FileTreeNode';
import './FileExplorer.css';

export function FileExplorer() {
  const { projectRoot } = useProject();
  const { openFile } = useEditor();
  const { tree, loadRoot, toggleDirectory } = useFileTree(projectRoot);

  useEffect(() => {
    loadRoot();
  }, [loadRoot]);

  return (
    <div className="file-explorer">
      <div className="file-explorer__header">Explorer</div>
      <div className="file-explorer__tree">
        {tree.map((node) => (
          <FileTreeNode
            key={node.path}
            node={node}
            depth={0}
            onFileClick={openFile}
            onDirectoryToggle={toggleDirectory}
          />
        ))}
        {tree.length === 0 && (
          <div className="file-explorer__empty">No project open</div>
        )}
      </div>
    </div>
  );
}
```

Create `src/client/code/components/organisms/LeftSidebar/FileExplorer/FileExplorer.css`:

```css
.file-explorer {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.file-explorer__header {
  padding: var(--spacing-3) var(--spacing-4);
  color: var(--on-surface-variant);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 1px;
  border-bottom: 1px solid var(--outline-variant);
}

.file-explorer__tree {
  flex: 1;
  overflow-y: auto;
  padding: var(--spacing-1-5) 0;
}

.file-explorer__empty {
  padding: var(--spacing-4);
  color: var(--on-surface-variant);
  font-size: var(--text-xs);
  text-align: center;
}
```

- [ ] **Step 4: Create LeftSidebar**

Create `src/client/code/components/organisms/LeftSidebar/LeftSidebar.tsx`:

```typescript
import type { ActivityPanel } from '../../../hooks/useActivityBar';
import { FileExplorer } from './FileExplorer/FileExplorer';

interface LeftSidebarProps {
  activePanel: ActivityPanel;
}

export function LeftSidebar({ activePanel }: LeftSidebarProps) {
  return (
    <div style={{ height: '100%', background: 'var(--surface-container)', borderRight: '1px solid var(--outline-variant)' }}>
      {activePanel === 'files' && <FileExplorer />}
      {activePanel === 'search' && <PlaceholderPanel label="Search" />}
      {activePanel === 'agents' && <PlaceholderPanel label="Agents" />}
      {activePanel === 'agencies' && <PlaceholderPanel label="Agencies" />}
      {activePanel === 'skills' && <PlaceholderPanel label="Skills" />}
    </div>
  );
}

function PlaceholderPanel({ label }: { label: string }) {
  return (
    <div style={{ padding: 16, color: 'var(--on-surface-variant)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px' }}>
      {label}
    </div>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): add FileExplorer with lazy directory loading"
```

---

## Phase 7: Code Client — Chat Sidebar

### Task 19: Build ChatPanel with agency/agent chat

**Files:**
- Create: `src/client/code/hooks/useAgencyChat.ts`
- Create: `src/client/code/components/organisms/RightSidebar/AgentPicker.tsx`
- Create: `src/client/code/components/organisms/RightSidebar/ChatPanel.tsx`
- Create: `src/client/code/components/organisms/RightSidebar/ChatPanel.css`

- [ ] **Step 1: Create useAgencyChat hook**

Create `src/client/code/hooks/useAgencyChat.ts`:

```typescript
import { useCallback, useState } from 'react';
import { trpc } from '@/client/shared/service';
import { useStreamEventHandler } from '@/client/shared/hooks/useStreamEventHandler';
import { useStreamExecution } from '@/client/shared/hooks/useStreamExecution';
import type { ChatMessageWithChunks } from '@/client/shared/types';
import { useEditor } from '../contexts/EditorContext';
import { useMonacoEditor } from './useMonacoEditor';

interface ChatContext {
  activeFile: { path: string; content: string; language: string } | null;
  selection: { text: string; startLine: number; endLine: number } | null;
  openFiles: string[];
  projectRoot: string;
}

export function useAgencyChat() {
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const { openFiles } = useEditor();

  const createTaskMutation = trpc.tasksRouter.createTask.useMutation();
  const streamHandler = useStreamEventHandler();

  const sendMessage = useCallback(async (prompt: string, context: ChatContext) => {
    // Add user message
    const userMessage: ChatMessageWithChunks = {
      role: 'user',
      content: prompt,
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setIsStreaming(true);

    try {
      // Create task for conversation
      const task = await createTaskMutation.mutateAsync({
        agentId: selectedAgentId!,
      });

      // The streaming will be handled via tRPC subscription
      // This is a simplified version — full implementation will use
      // the shared executeStream utility with the context attached
      const assistantMessage: ChatMessageWithChunks = {
        role: 'assistant',
        content: '',
        timestamp: new Date(),
        parts: [],
      };
      setMessages((prev) => [...prev, assistantMessage]);

    } catch (error) {
      const errorMessage: ChatMessageWithChunks = {
        role: 'assistant',
        content: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
        timestamp: new Date(),
        isError: true,
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsStreaming(false);
    }
  }, [selectedAgentId, createTaskMutation]);

  return {
    messages,
    isStreaming,
    selectedAgentId,
    setSelectedAgentId,
    sendMessage,
    clearMessages: () => setMessages([]),
  };
}
```

- [ ] **Step 2: Create AgentPicker**

Create `src/client/code/components/organisms/RightSidebar/AgentPicker.tsx`:

```typescript
import { trpc } from '@/client/shared/service';

interface AgentPickerProps {
  selectedAgentId: string | null;
  onSelect: (agentId: string) => void;
}

export function AgentPicker({ selectedAgentId, onSelect }: AgentPickerProps) {
  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();

  return (
    <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--outline-variant)' }}>
      <select
        value={selectedAgentId || ''}
        onChange={(e) => onSelect(e.target.value)}
        style={{
          width: '100%',
          padding: '6px 8px',
          background: 'var(--surface-container-highest)',
          color: 'var(--on-surface)',
          border: '1px solid var(--outline)',
          borderRadius: 'var(--radius-md)',
          fontSize: 'var(--text-xs)',
          fontFamily: 'var(--font-family-base)',
        }}
      >
        <option value="">Select an agent...</option>
        {agents?.map((agent) => (
          <option key={agent.id} value={agent.id}>{agent.name}</option>
        ))}
      </select>
    </div>
  );
}
```

- [ ] **Step 3: Create ChatPanel**

Create `src/client/code/components/organisms/RightSidebar/ChatPanel.tsx`:

```typescript
import { useCallback, useRef, useState } from 'react';
import { ChatMessage } from '@/client/shared/components/molecules/ChatMessage';
import { useAutoScroll } from '@/client/shared/hooks/useAutoScroll';
import { useEditor } from '../../../contexts/EditorContext';
import { useProject } from '../../../contexts/ProjectContext';
import { useAgencyChat } from '../../../hooks/useAgencyChat';
import { AgentPicker } from './AgentPicker';
import './ChatPanel.css';

export function ChatPanel() {
  const [input, setInput] = useState('');
  const { projectRoot } = useProject();
  const { openFiles, activeFilePath } = useEditor();
  const { messages, isStreaming, selectedAgentId, setSelectedAgentId, sendMessage } = useAgencyChat();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useAutoScroll(messagesEndRef, [messages]);

  const handleSend = useCallback(() => {
    if (!input.trim() || !selectedAgentId) return;

    sendMessage(input.trim(), {
      activeFile: activeFilePath ? { path: activeFilePath, content: '', language: '' } : null,
      selection: null,
      openFiles: openFiles.map((f) => f.path),
      projectRoot,
    });
    setInput('');
  }, [input, selectedAgentId, activeFilePath, openFiles, projectRoot, sendMessage]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="chat-panel">
      <AgentPicker selectedAgentId={selectedAgentId} onSelect={setSelectedAgentId} />

      <div className="chat-panel__messages">
        {messages.map((msg, i) => (
          <ChatMessage key={i} message={msg} />
        ))}
        <div ref={messagesEndRef} />
      </div>

      <div className="chat-panel__input-area">
        <textarea
          className="chat-panel__input"
          placeholder={selectedAgentId ? 'Ask the agent...' : 'Select an agent first'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!selectedAgentId || isStreaming}
          rows={3}
        />
        <div className="chat-panel__input-actions">
          <span className="chat-panel__context-hint">
            {activeFilePath ? `📎 ${activeFilePath.split('/').pop()}` : 'No file context'}
          </span>
          <button
            type="button"
            className="chat-panel__send"
            onClick={handleSend}
            disabled={!input.trim() || !selectedAgentId || isStreaming}
          >
            ➤
          </button>
        </div>
      </div>
    </div>
  );
}
```

Create `src/client/code/components/organisms/RightSidebar/ChatPanel.css`:

```css
.chat-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--surface-container);
  border-left: 1px solid var(--outline-variant);
}

.chat-panel__messages {
  flex: 1;
  overflow-y: auto;
  padding: var(--spacing-3);
  display: flex;
  flex-direction: column;
  gap: var(--spacing-3);
}

.chat-panel__input-area {
  padding: var(--spacing-3);
  border-top: 1px solid var(--outline-variant);
}

.chat-panel__input {
  width: 100%;
  padding: var(--spacing-3);
  background: var(--surface-container-highest);
  color: var(--on-surface);
  border: 1px solid var(--outline);
  border-radius: var(--radius-lg);
  font-size: var(--text-xs);
  font-family: var(--font-family-base);
  resize: none;
}

.chat-panel__input:focus {
  outline: none;
  border-color: var(--accent);
}

.chat-panel__input-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: var(--spacing-2);
}

.chat-panel__context-hint {
  font-size: 10px;
  color: var(--on-surface-variant);
}

.chat-panel__send {
  background: var(--accent);
  color: var(--on-accent);
  border: none;
  border-radius: var(--radius-md);
  padding: var(--spacing-1) var(--spacing-3);
  cursor: pointer;
  font-size: 14px;
}

.chat-panel__send:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
```

- [ ] **Step 4: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): add ChatPanel with agent picker and streaming chat"
```

---

## Phase 8: Code Client — Search Panel

### Task 20: Build SearchPanel

**Files:**
- Create: `src/client/code/hooks/useProjectSearch.ts`
- Create: `src/client/code/components/organisms/LeftSidebar/SearchPanel/SearchPanel.tsx`
- Create: `src/client/code/components/organisms/LeftSidebar/SearchPanel/SearchPanel.css`

- [ ] **Step 1: Create useProjectSearch hook**

Create `src/client/code/hooks/useProjectSearch.ts`:

```typescript
import { useCallback, useState } from 'react';

export interface SearchResult {
  filePath: string;
  line: number;
  content: string;
}

export function useProjectSearch(projectRoot: string) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const search = useCallback(async (searchQuery: string) => {
    if (!searchQuery.trim() || !projectRoot) return;
    setIsSearching(true);

    try {
      // Use filesystem + grep-like search via tRPC
      // For MVP, this calls a search endpoint on the server
      // Implementation will depend on server-side search capability
      const response = await fetch(
        `/trpc/filesystemRouter.searchFiles?input=${encodeURIComponent(
          JSON.stringify({ path: projectRoot, query: searchQuery }),
        )}`,
      );
      const data = await response.json();
      setResults(data?.result?.data ?? []);
    } catch {
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [projectRoot]);

  return { query, setQuery, results, isSearching, search };
}
```

- [ ] **Step 2: Create SearchPanel**

Create `src/client/code/components/organisms/LeftSidebar/SearchPanel/SearchPanel.tsx`:

```typescript
import { useCallback } from 'react';
import { useProject } from '../../../../contexts/ProjectContext';
import { useEditor } from '../../../../contexts/EditorContext';
import { useProjectSearch } from '../../../../hooks/useProjectSearch';
import { useDebouncedCallback } from '@/client/shared/hooks/useDebounce';
import './SearchPanel.css';

export function SearchPanel() {
  const { projectRoot } = useProject();
  const { openFile } = useEditor();
  const { query, setQuery, results, isSearching, search } = useProjectSearch(projectRoot);

  const debouncedSearch = useDebouncedCallback((q: string) => search(q), 300);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setQuery(value);
    debouncedSearch(value);
  }, [setQuery, debouncedSearch]);

  return (
    <div className="search-panel">
      <div className="search-panel__header">Search</div>
      <div className="search-panel__input-wrapper">
        <input
          className="search-panel__input"
          placeholder="Search in files..."
          value={query}
          onChange={handleInputChange}
        />
      </div>
      <div className="search-panel__results">
        {isSearching && <div className="search-panel__loading">Searching...</div>}
        {results.map((result, i) => (
          <button
            key={`${result.filePath}:${result.line}:${i}`}
            type="button"
            className="search-panel__result"
            onClick={() => openFile(result.filePath)}
          >
            <span className="search-panel__result-file">{result.filePath.split('/').pop()}</span>
            <span className="search-panel__result-line">:{result.line}</span>
            <span className="search-panel__result-content">{result.content.trim()}</span>
          </button>
        ))}
        {!isSearching && query && results.length === 0 && (
          <div className="search-panel__empty">No results found</div>
        )}
      </div>
    </div>
  );
}
```

Create `src/client/code/components/organisms/LeftSidebar/SearchPanel/SearchPanel.css`:

```css
.search-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.search-panel__header {
  padding: var(--spacing-3) var(--spacing-4);
  color: var(--on-surface-variant);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 1px;
  border-bottom: 1px solid var(--outline-variant);
}

.search-panel__input-wrapper {
  padding: var(--spacing-2) var(--spacing-3);
}

.search-panel__input {
  width: 100%;
  padding: var(--spacing-2) var(--spacing-3);
  background: var(--surface-container-highest);
  color: var(--on-surface);
  border: 1px solid var(--outline);
  border-radius: var(--radius-md);
  font-size: var(--text-xs);
  font-family: var(--font-family-base);
}

.search-panel__input:focus {
  outline: none;
  border-color: var(--accent);
}

.search-panel__results {
  flex: 1;
  overflow-y: auto;
}

.search-panel__result {
  display: flex;
  gap: var(--spacing-1);
  width: 100%;
  padding: var(--spacing-1) var(--spacing-4);
  border: none;
  background: transparent;
  color: var(--on-surface);
  cursor: pointer;
  font-size: var(--text-xs);
  font-family: var(--font-family-base);
  text-align: left;
}

.search-panel__result:hover { background: var(--surface-container-high); }

.search-panel__result-file { color: var(--on-surface); }
.search-panel__result-line { color: var(--on-surface-variant); }
.search-panel__result-content { color: var(--on-surface-variant); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.search-panel__loading,
.search-panel__empty {
  padding: var(--spacing-4);
  color: var(--on-surface-variant);
  font-size: var(--text-xs);
  text-align: center;
}
```

- [ ] **Step 3: Update LeftSidebar to use SearchPanel**

Edit `src/client/code/components/organisms/LeftSidebar/LeftSidebar.tsx`:

```typescript
import type { ActivityPanel } from '../../../hooks/useActivityBar';
import { FileExplorer } from './FileExplorer/FileExplorer';
import { SearchPanel } from './SearchPanel/SearchPanel';

interface LeftSidebarProps {
  activePanel: ActivityPanel;
}

export function LeftSidebar({ activePanel }: LeftSidebarProps) {
  return (
    <div style={{ height: '100%', background: 'var(--surface-container)', borderRight: '1px solid var(--outline-variant)' }}>
      {activePanel === 'files' && <FileExplorer />}
      {activePanel === 'search' && <SearchPanel />}
      {activePanel === 'agents' && <PlaceholderPanel label="Agents" />}
      {activePanel === 'agencies' && <PlaceholderPanel label="Agencies" />}
      {activePanel === 'skills' && <PlaceholderPanel label="Skills" />}
    </div>
  );
}

function PlaceholderPanel({ label }: { label: string }) {
  return (
    <div style={{ padding: 16, color: 'var(--on-surface-variant)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px' }}>
      {label} — Coming soon
    </div>
  );
}
```

- [ ] **Step 4: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): add SearchPanel with debounced project search"
```

---

## Phase 9: Code Client — Keybindings & Final Assembly

### Task 21: Add keybindings and wire everything together

**Files:**
- Create: `src/client/code/hooks/useKeybindings.ts`
- Modify: `src/client/code/components/pages/Workspace/Workspace.tsx`

- [ ] **Step 1: Create useKeybindings hook**

Create `src/client/code/hooks/useKeybindings.ts`:

```typescript
import { useEffect } from 'react';
import { DEFAULT_KEYBINDINGS } from '../constants/keybindings';

type ActionHandler = () => void;

export function useKeybindings(actions: Record<string, ActionHandler>) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = buildKeyString(e);
      const binding = DEFAULT_KEYBINDINGS.find((b) => b.key === key);
      if (!binding) return;

      const handler = actions[binding.action];
      if (handler) {
        e.preventDefault();
        handler();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actions]);
}

function buildKeyString(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.shiftKey) parts.push('shift');
  if (e.altKey) parts.push('alt');

  let key = e.key.toLowerCase();
  if (key === '`') key = '`';
  if (key === 'tab') key = 'tab';
  parts.push(key);

  return parts.join('+');
}
```

- [ ] **Step 2: Update Workspace to wire all components**

Edit `src/client/code/components/pages/Workspace/Workspace.tsx`:

```typescript
import { useCallback, useMemo, useState } from 'react';
import { IDELayout } from '../../templates/IDELayout/IDELayout';
import { ActivityBar } from '../../organisms/ActivityBar/ActivityBar';
import { StatusBar } from '../../organisms/StatusBar/StatusBar';
import { LeftSidebar } from '../../organisms/LeftSidebar/LeftSidebar';
import { EditorArea } from '../../organisms/EditorArea/EditorArea';
import { BottomPanel } from '../../organisms/BottomPanel/BottomPanel';
import { ChatPanel } from '../../organisms/RightSidebar/ChatPanel';
import { usePanelLayout } from '../../../hooks/usePanelLayout';
import { useActivityBar } from '../../../hooks/useActivityBar';
import { useKeybindings } from '../../../hooks/useKeybindings';
import { useProject } from '../../../contexts/ProjectContext';
import { useEditor } from '../../../contexts/EditorContext';

export function Workspace() {
  const { visibility, toggleLeftSidebar, toggleRightSidebar, toggleBottomPanel } = usePanelLayout();
  const { activePanel, switchPanel } = useActivityBar();
  const { projectName } = useProject();
  const { activeFilePath, openFiles } = useEditor();
  const [cursorPosition, setCursorPosition] = useState<{ line: number; col: number } | null>(null);

  const activeFile = openFiles.find((f) => f.path === activeFilePath);

  const keybindingActions = useMemo(() => ({
    toggleLeftSidebar,
    toggleTerminal: toggleBottomPanel,
    toggleBottomPanel,
    focusFileExplorer: () => switchPanel('files'),
    focusSearch: () => switchPanel('search'),
    focusChat: () => {}, // TODO: focus chat input
  }), [toggleLeftSidebar, toggleBottomPanel, switchPanel]);

  useKeybindings(keybindingActions);

  return (
    <IDELayout
      visibility={visibility}
      titleBar={
        <div className="ide-layout__title-bar">
          <div className="ide-layout__title-bar__brand">
            <span className="ide-layout__title-bar__brand-name">⬡ Lilka Code</span>
            <span className="ide-layout__title-bar__project">{projectName}</span>
          </div>
        </div>
      }
      activityBar={
        <ActivityBar
          activePanel={activePanel}
          onPanelChange={switchPanel}
          onSettingsClick={() => {}}
        />
      }
      leftSidebar={<LeftSidebar activePanel={activePanel} />}
      editor={<EditorArea onCursorChange={(line, col) => setCursorPosition({ line, col })} />}
      bottomPanel={<BottomPanel />}
      rightSidebar={<ChatPanel />}
      statusBar={
        <StatusBar
          projectName={projectName}
          language={activeFile?.language || ''}
          cursorPosition={cursorPosition}
          agentStatus="idle"
        />
      }
    />
  );
}
```

- [ ] **Step 3: Verify full app runs**

```bash
bun run start:code:dev
```

Open `http://localhost:5174` — full IDE should render with:
- Activity bar switching sidebar panels
- File explorer loading directories
- Monaco editor with multi-tab
- Terminal in bottom panel
- Chat sidebar with agent picker
- Keyboard shortcuts working (Ctrl+B, Ctrl+`, etc.)
- Status bar showing cursor position and language

- [ ] **Step 4: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): add keybindings and wire all components in Workspace"
```

---

## Phase 10: LSP Integration

### Task 22: Connect Monaco to LSP server

**Files:**
- Create: `src/client/code/hooks/useLSP.ts`
- Modify: `src/client/code/hooks/useMonacoEditor.ts`

- [ ] **Step 1: Install Monaco language client**

```bash
bun add monaco-languageclient vscode-languageclient vscode-ws-jsonrpc
```

- [ ] **Step 2: Create useLSP hook**

Create `src/client/code/hooks/useLSP.ts`:

```typescript
import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc } from '@/client/shared/service';

interface UseLSPOptions {
  language: string;
  rootPath: string;
}

export function useLSP({ language, rootPath }: UseLSPOptions) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const startMutation = trpc.lspRouter.startSession.useMutation();
  const sendMutation = trpc.lspRouter.send.useMutation();
  const destroyMutation = trpc.lspRouter.destroySession.useMutation();

  // Subscribe to LSP messages
  trpc.lspRouter.subscribe.useSubscription(sessionId ?? '', {
    enabled: !!sessionId,
    onData: (message) => {
      // Route LSP responses back to Monaco
      // This will be connected to monaco-languageclient
      console.log('LSP message:', message);
    },
  });

  const connect = useCallback(async () => {
    if (!rootPath) return;
    try {
      const session = await startMutation.mutateAsync({ language, rootPath });
      setSessionId(session.id);
      setIsConnected(true);
    } catch (error) {
      console.error('Failed to start LSP:', error);
    }
  }, [language, rootPath, startMutation]);

  const disconnect = useCallback(async () => {
    if (!sessionId) return;
    await destroyMutation.mutateAsync(sessionId);
    setSessionId(null);
    setIsConnected(false);
  }, [sessionId, destroyMutation]);

  const sendMessage = useCallback((message: any) => {
    if (!sessionId) return;
    sendMutation.mutate({ sessionId, message });
  }, [sessionId, sendMutation]);

  useEffect(() => {
    connect();
    return () => { disconnect(); };
  }, [rootPath]);

  return { isConnected, sendMessage, sessionId };
}
```

- [ ] **Step 3: Verify LSP connects**

```bash
bun run start:code:dev
```

Open browser console — should see LSP initialization messages when opening the app with a project root that has a `tsconfig.json`.

- [ ] **Step 4: Commit**

```bash
git add src/client/code/hooks/useLSP.ts
git commit -m "feat(code): add LSP connection hook via tRPC subscriptions"
```

---

## Phase 11: Final Integration

### Task 23: Add project opener and final polish

**Files:**
- Modify: `src/client/code/components/pages/Workspace/Workspace.tsx`
- Modify: `src/client/code/main.tsx`

- [ ] **Step 1: Add project root picker on startup**

If no project is set, show a simple folder picker using the filesystem API. Edit `Workspace.tsx` to check `projectRoot`:

```typescript
// Add to Workspace component, before the return:
const { projectRoot, setProjectRoot } = useProject();
const [showFolderInput, setShowFolderInput] = useState(!projectRoot);

if (showFolderInput) {
  return (
    <div style={{
      width: '100%', height: '100%',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: '16px', background: 'var(--surface-basis)', color: 'var(--on-surface)',
      fontFamily: 'var(--font-family-base)',
    }}>
      <h2 style={{ color: 'var(--on-primary-container)' }}>⬡ Lilka Code</h2>
      <p style={{ color: 'var(--on-surface-variant)' }}>Enter project path to open</p>
      <input
        type="text"
        placeholder="/path/to/project"
        style={{
          width: 400, padding: '12px 16px',
          background: 'var(--surface-container-high)', color: 'var(--on-surface)',
          border: '1px solid var(--outline)', borderRadius: 'var(--radius-lg)',
          fontSize: 'var(--text-sm)',
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            setProjectRoot(e.currentTarget.value);
            setShowFolderInput(false);
          }
        }}
      />
    </div>
  );
}
```

- [ ] **Step 2: Run full typecheck**

```bash
bun run typecheck
```

Fix any remaining type errors.

- [ ] **Step 3: Final verification**

```bash
bun run start:code:dev
```

Test the full flow:
1. Enter a project path
2. File explorer loads
3. Click a file — opens in editor with syntax highlighting
4. Type in editor — tab shows dirty indicator
5. Open terminal — shell works
6. Open chat — select agent, send message
7. Keyboard shortcuts work (Ctrl+B, Ctrl+`, Ctrl+Shift+F)
8. Search panel searches files
9. Switch activity bar panels

- [ ] **Step 4: Commit**

```bash
git add src/client/code/
git commit -m "feat(code): add project opener and final integration"
```

---

## Summary

| Phase | Tasks | Description |
|-------|-------|-------------|
| 1 | 1-7 | Shared library extraction from cowork |
| 2 | 8-10 | Server additions (writeFile, terminal, LSP) |
| 3 | 11-15 | Code client foundation (scaffold, contexts, layout) |
| 4 | 16 | Monaco Editor integration |
| 5 | 17 | xterm.js terminal integration |
| 6 | 18 | File explorer |
| 7 | 19 | Chat sidebar |
| 8 | 20 | Search panel |
| 9 | 21 | Keybindings + final assembly |
| 10 | 22 | LSP integration |
| 11 | 23 | Project opener + polish |
