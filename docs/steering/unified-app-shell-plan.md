# Unified App Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) and superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unify lilka-code and lilka-cowork into a single app at `src/client/lilka/` with a global mode switcher (Code, Chat, Cowork, Management).

**Architecture:** A new app shell at `src/client/lilka/` absorbs `shared/`, hosts global providers, and lazy-loads each mode from `modes/`. The ModeSwitcher pill sits centered in the header, showing only the active mode and expanding inline on hover.

**Tech Stack:** React 19, TypeScript, Vite, tRPC, Allotment, CSS custom properties

**Spec:** `docs/steering/unified-app-shell-design.md`

---

## File Map

### New files to create

```
src/client/lilka/
├── index.html
├── main.tsx
├── vite.config.ts
├── App.tsx
├── contexts/
│   └── AppModeContext.tsx
├── components/
│   └── shell/
│       ├── AppShell.tsx
│       ├── AppShell.css
│       ├── ModeSwitcher.tsx
│       └── ModeSwitcher.css
└── modes/
    ├── code/
    │   └── CodeView.tsx
    ├── chat/
    │   ├── ChatView.tsx
    │   └── ChatView.css
    ├── cowork/
    │   └── CoworkView.tsx
    └── management/
        ├── ManagementView.tsx
        └── ManagementView.css
```

### Files to move (directory renames)

```
src/client/shared/components/    → src/client/lilka/components/
src/client/shared/contexts/      → src/client/lilka/contexts/        (AuthContext merges here)
src/client/shared/hooks/         → src/client/lilka/hooks/
src/client/shared/service/       → src/client/lilka/service/
src/client/shared/tokens/        → src/client/lilka/tokens/
src/client/shared/types/         → src/client/lilka/types/
src/client/shared/utils/         → src/client/lilka/utils/
src/client/shared/constants/     → src/client/lilka/constants/
src/client/shared/config.ts      → src/client/lilka/config.ts
src/client/code/components/      → src/client/lilka/modes/code/components/
src/client/code/contexts/        → src/client/lilka/modes/code/contexts/
src/client/code/hooks/           → src/client/lilka/modes/code/hooks/
src/client/code/constants/       → src/client/lilka/modes/code/constants/
src/client/code/config.ts        → (deleted, shared config.ts used instead)
src/client/cowork/components/    → src/client/lilka/modes/cowork/components/
src/client/cowork/hooks/         → src/client/lilka/modes/cowork/hooks/
src/client/cowork/config.ts      → (deleted, shared config.ts used instead)
```

### Files to delete after migration

```
src/client/shared/               (entire directory)
src/client/code/main.tsx
src/client/code/index.html
src/client/code/vite.config.ts
src/client/code/config.ts
src/client/cowork/main.tsx
src/client/cowork/index.html
src/client/cowork/vite.config.ts
src/client/cowork/config.ts
```

---

## Task 1: Create App Shell scaffold (entry point, Vite config, index.html)

**Files:**
- Create: `src/client/lilka/index.html`
- Create: `src/client/lilka/vite.config.ts`
- Create: `src/client/lilka/main.tsx` (minimal — just renders a placeholder)

- [ ] **Step 1: Create index.html**

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Lilka</title>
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

- [ ] **Step 2: Create vite.config.ts**

```typescript
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client/lilka',
  plugins: [react({})],
  resolve: {
    alias: {
      '@/': path.resolve(__dirname, '../../../src/') + '/',
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/trpc': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  optimizeDeps: {
    include: ['monaco-editor'],
  },
  build: {
    outDir: '../../../dist',
    emptyOutDir: true,
  },
});
```

- [ ] **Step 3: Create minimal main.tsx**

```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';

function App() {
  return <div style={{ color: 'white', padding: 32 }}>Lilka App Shell — scaffold OK</div>;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

- [ ] **Step 4: Verify the scaffold starts**

Run: `npx vite --config src/client/lilka/vite.config.ts`
Expected: Dev server on http://localhost:5173 showing "Lilka App Shell — scaffold OK"

- [ ] **Step 5: Commit**

```bash
git add src/client/lilka/index.html src/client/lilka/vite.config.ts src/client/lilka/main.tsx
git commit -m "feat: scaffold unified app shell entry point"
```

---

## Task 2: Move shared/ into lilka/

**Files:**
- Move: `src/client/shared/*` → `src/client/lilka/`
- Modify: all `@/client/shared/` imports across the codebase

This task moves all shared code into `src/client/lilka/` and updates import paths. The old code/ and cowork/ apps will temporarily have broken imports — that's OK, they'll be migrated in Tasks 5 and 6.

- [ ] **Step 1: Move shared directories into lilka**

```bash
# Move each directory/file from shared/ into lilka/
cp -r src/client/shared/components/ src/client/lilka/components/
cp -r src/client/shared/contexts/ src/client/lilka/contexts/
cp -r src/client/shared/hooks/ src/client/lilka/hooks/
cp -r src/client/shared/service/ src/client/lilka/service/
cp -r src/client/shared/tokens/ src/client/lilka/tokens/
cp -r src/client/shared/types/ src/client/lilka/types/
cp -r src/client/shared/utils/ src/client/lilka/utils/
cp -r src/client/shared/constants/ src/client/lilka/constants/
cp src/client/shared/config.ts src/client/lilka/config.ts
```

- [ ] **Step 2: Update imports in moved files**

Inside the files that were in `shared/`, update any internal references. The key change:

- `../config` stays the same (relative within lilka/)
- `../service` stays the same
- No `@/client/shared/` references should exist inside shared files — they use relative imports

Check for any `@/client/shared/` references inside the moved files:

```bash
grep -r "@/client/shared/" src/client/lilka/ --include="*.ts" --include="*.tsx"
```

If found, replace `@/client/shared/` with relative paths within `src/client/lilka/`.

- [ ] **Step 3: Update main.tsx to use moved files**

Replace `src/client/lilka/main.tsx` with:

```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import './tokens/tokens.css';

function App() {
  return <div style={{ color: 'var(--on-surface)', padding: 32, background: 'var(--surface-basis)', height: '100%' }}>Lilka App Shell — shared moved OK</div>;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

- [ ] **Step 4: Verify tokens load**

Run: `npx vite --config src/client/lilka/vite.config.ts`
Expected: Dark background with light text using design tokens

- [ ] **Step 5: Commit**

```bash
git add src/client/lilka/
git commit -m "feat: move shared/ contents into lilka/ app shell"
```

---

## Task 3: Create AppModeContext

**Files:**
- Create: `src/client/lilka/contexts/AppModeContext.tsx`

- [ ] **Step 1: Create AppModeContext**

```tsx
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type AppMode = 'code' | 'chat' | 'cowork' | 'management';

export interface ModeConfig {
  id: AppMode;
  label: string;
  icon: string;
}

export const APP_MODES: ModeConfig[] = [
  { id: 'code', label: 'Code', icon: '</>' },
  { id: 'chat', label: 'Chat', icon: '💬' },
  { id: 'cowork', label: 'Cowork', icon: '☆' },
  { id: 'management', label: 'Management', icon: '⚙' },
];

interface AppModeContextValue {
  activeMode: AppMode;
  setActiveMode: (mode: AppMode) => void;
  availableModes: ModeConfig[];
}

const AppModeContext = createContext<AppModeContextValue | null>(null);

function isValidMode(value: string | null): value is AppMode {
  return value === 'code' || value === 'chat' || value === 'cowork' || value === 'management';
}

export function AppModeProvider({ children }: { children: ReactNode }) {
  const [activeMode, setActiveModeState] = useState<AppMode>(() => {
    const stored = localStorage.getItem('lilka:activeMode');
    return isValidMode(stored) ? stored : 'code';
  });

  const setActiveMode = useCallback((mode: AppMode) => {
    setActiveModeState(mode);
    localStorage.setItem('lilka:activeMode', mode);
  }, []);

  const value = useMemo(
    () => ({ activeMode, setActiveMode, availableModes: APP_MODES }),
    [activeMode, setActiveMode],
  );

  return <AppModeContext.Provider value={value}>{children}</AppModeContext.Provider>;
}

export function useAppMode() {
  const ctx = useContext(AppModeContext);
  if (!ctx) throw new Error('useAppMode must be used within AppModeProvider');
  return ctx;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/client/lilka/contexts/AppModeContext.tsx
git commit -m "feat: add AppModeContext with localStorage persistence"
```

---

## Task 4: Create ModeSwitcher and AppShell

**Files:**
- Create: `src/client/lilka/components/shell/ModeSwitcher.tsx`
- Create: `src/client/lilka/components/shell/ModeSwitcher.css`
- Create: `src/client/lilka/components/shell/AppShell.tsx`
- Create: `src/client/lilka/components/shell/AppShell.css`
- Modify: `src/client/lilka/main.tsx`

- [ ] **Step 1: Create ModeSwitcher.css**

```css
.mode-switcher {
  display: flex;
  align-items: center;
  background: var(--surface-container-high);
  border-radius: var(--radius-full);
  padding: 4px;
  cursor: pointer;
  overflow: hidden;
  transition: max-width 250ms ease;
  max-width: 180px;
}

.mode-switcher--expanded {
  max-width: 600px;
}

.mode-switcher__item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: var(--radius-full);
  white-space: nowrap;
  border: none;
  background: none;
  cursor: pointer;
  font-family: var(--font-family-base);
  font-size: var(--text-sm);
  color: var(--on-surface-variant);
  transition: opacity 200ms ease, transform 200ms ease;
}

.mode-switcher__item--active {
  background: var(--accent-container);
  border: 1px solid rgba(6, 182, 212, 0.25);
  color: var(--accent-hover);
  font-weight: 600;
}

.mode-switcher__item--inactive {
  opacity: 0;
  transform: translateX(-8px);
  pointer-events: none;
}

.mode-switcher--expanded .mode-switcher__item--inactive {
  opacity: 1;
  transform: translateX(0);
  pointer-events: auto;
}

.mode-switcher__item--inactive:hover {
  background: var(--surface-container-highest);
  color: var(--on-surface);
}

.mode-switcher__dots {
  display: flex;
  align-items: center;
  padding: 5px 8px;
  border: none;
  background: none;
  color: var(--on-surface-variant);
  cursor: pointer;
  font-size: var(--text-sm);
  font-family: var(--font-family-base);
  transition: opacity 200ms ease;
}

.mode-switcher--expanded .mode-switcher__dots {
  opacity: 0;
  width: 0;
  padding: 0;
  overflow: hidden;
}

.mode-switcher__icon {
  font-size: 14px;
  line-height: 1;
}

/* Keyboard navigation */
.mode-switcher:focus-within {
  box-shadow: var(--focus-ring);
}

/* Reduced motion */
@media (prefers-reduced-motion: reduce) {
  .mode-switcher,
  .mode-switcher__item,
  .mode-switcher__dots {
    transition: none;
  }
}
```

- [ ] **Step 2: Create ModeSwitcher.tsx**

```tsx
import { useCallback, useRef, useState } from 'react';
import { useAppMode, type AppMode } from '../../contexts/AppModeContext';
import './ModeSwitcher.css';

export function ModeSwitcher() {
  const { activeMode, setActiveMode, availableModes } = useAppMode();
  const [expanded, setExpanded] = useState(false);
  const collapseTimerRef = useRef<number>();
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseEnterDots = useCallback(() => {
    clearTimeout(collapseTimerRef.current);
    setExpanded(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    collapseTimerRef.current = window.setTimeout(() => {
      setExpanded(false);
    }, 300);
  }, []);

  const handleMouseEnterContainer = useCallback(() => {
    clearTimeout(collapseTimerRef.current);
  }, []);

  const handleSelectMode = useCallback((mode: AppMode) => {
    setActiveMode(mode);
    setExpanded(false);
  }, [setActiveMode]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const modes = availableModes.map(m => m.id);
    const currentIndex = modes.indexOf(activeMode);

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = modes[(currentIndex + 1) % modes.length];
      setActiveMode(next);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = modes[(currentIndex - 1 + modes.length) % modes.length];
      setActiveMode(prev);
    }
  }, [activeMode, availableModes, setActiveMode]);

  const activeConfig = availableModes.find(m => m.id === activeMode)!;

  return (
    <div
      ref={containerRef}
      className={`mode-switcher ${expanded ? 'mode-switcher--expanded' : ''}`}
      onMouseLeave={handleMouseLeave}
      onMouseEnter={handleMouseEnterContainer}
      role="tablist"
      aria-label="Application mode"
      onKeyDown={handleKeyDown}
    >
      {/* Active mode — always visible */}
      <button
        className="mode-switcher__item mode-switcher__item--active"
        role="tab"
        aria-selected={true}
        tabIndex={0}
      >
        <span className="mode-switcher__icon">{activeConfig.icon}</span>
        {activeConfig.label}
      </button>

      {/* Dots — visible when collapsed */}
      <button
        className="mode-switcher__dots"
        onMouseEnter={handleMouseEnterDots}
        aria-expanded={expanded}
        aria-label="Show all modes"
        tabIndex={-1}
      >
        ···
      </button>

      {/* Inactive modes — visible when expanded */}
      {availableModes
        .filter(m => m.id !== activeMode)
        .map(mode => (
          <button
            key={mode.id}
            className="mode-switcher__item mode-switcher__item--inactive"
            role="tab"
            aria-selected={false}
            tabIndex={expanded ? 0 : -1}
            onClick={() => handleSelectMode(mode.id)}
          >
            <span className="mode-switcher__icon">{mode.icon}</span>
            {mode.label}
          </button>
        ))}
    </div>
  );
}
```

- [ ] **Step 3: Create AppShell.css**

```css
.app-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: var(--surface-basis);
}

.app-shell__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 40px;
  padding: 0 var(--spacing-4);
  background: var(--surface-container-low);
  border-bottom: 1px solid var(--outline-variant);
  flex-shrink: 0;
}

.app-shell__header-left {
  display: flex;
  align-items: center;
  gap: var(--spacing-2);
  min-width: 120px;
}

.app-shell__header-center {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
}

.app-shell__header-right {
  display: flex;
  align-items: center;
  gap: var(--spacing-2);
  min-width: 120px;
  justify-content: flex-end;
}

.app-shell__brand {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--on-primary-container);
}

.app-shell__content {
  flex: 1;
  overflow: hidden;
}
```

- [ ] **Step 4: Create AppShell.tsx**

```tsx
import { Suspense, lazy } from 'react';
import { useAppMode } from '../../contexts/AppModeContext';
import { ModeSwitcher } from './ModeSwitcher';
import './AppShell.css';

const CodeView = lazy(() => import('../../modes/code/CodeView'));
const ChatView = lazy(() => import('../../modes/chat/ChatView'));
const CoworkView = lazy(() => import('../../modes/cowork/CoworkView'));
const ManagementView = lazy(() => import('../../modes/management/ManagementView'));

const MODE_VIEWS = {
  code: CodeView,
  chat: ChatView,
  cowork: CoworkView,
  management: ManagementView,
} as const;

function LoadingFallback() {
  return (
    <div className="flex-center" style={{ height: '100%', color: 'var(--on-surface-variant)' }}>
      Loading...
    </div>
  );
}

export function AppShell() {
  const { activeMode } = useAppMode();
  const ActiveView = MODE_VIEWS[activeMode];

  return (
    <div className="app-shell">
      <header className="app-shell__header">
        <div className="app-shell__header-left">
          <span className="app-shell__brand">⬡ Lilka</span>
        </div>
        <div className="app-shell__header-center">
          <ModeSwitcher />
        </div>
        <div className="app-shell__header-right">
          {/* UserMenu will be added here later */}
        </div>
      </header>
      <main className="app-shell__content">
        <Suspense fallback={<LoadingFallback />}>
          <ActiveView />
        </Suspense>
      </main>
    </div>
  );
}
```

- [ ] **Step 5: Create placeholder views for all 4 modes**

Create `src/client/lilka/modes/code/CodeView.tsx`:
```tsx
export default function CodeView() {
  return <div style={{ padding: 32, color: 'var(--on-surface)' }}>Code Mode — placeholder</div>;
}
```

Create `src/client/lilka/modes/chat/ChatView.tsx`:
```tsx
export default function ChatView() {
  return <div style={{ padding: 32, color: 'var(--on-surface)' }}>Chat Mode — placeholder</div>;
}
```

Create `src/client/lilka/modes/cowork/CoworkView.tsx`:
```tsx
export default function CoworkView() {
  return <div style={{ padding: 32, color: 'var(--on-surface)' }}>Cowork Mode — placeholder</div>;
}
```

Create `src/client/lilka/modes/management/ManagementView.tsx`:
```tsx
export default function ManagementView() {
  return <div style={{ padding: 32, color: 'var(--on-surface)' }}>Management Mode — placeholder</div>;
}
```

- [ ] **Step 6: Wire App.tsx with providers**

Create `src/client/lilka/App.tsx`:

```tsx
import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { TRPCProvider } from './service';
import { AppShell } from './components/shell/AppShell';

export function App() {
  return (
    <TRPCProvider>
      <AuthProvider>
        <AppModeProvider>
          <AppShell />
        </AppModeProvider>
      </AuthProvider>
    </TRPCProvider>
  );
}
```

- [ ] **Step 7: Update main.tsx to use App**

Replace `src/client/lilka/main.tsx`:

```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './tokens/tokens.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

- [ ] **Step 8: Verify the shell works with mode switching**

Run: `npx vite --config src/client/lilka/vite.config.ts`
Expected:
- Dark header with "⬡ Lilka" on left, mode switcher centered
- Switcher shows active mode + "···"
- Hovering "···" expands to show all 4 modes
- Clicking a mode switches the content below
- Refresh preserves the last selected mode

- [ ] **Step 9: Commit**

```bash
git add src/client/lilka/
git commit -m "feat: add AppShell with ModeSwitcher and placeholder views"
```

---

## Task 5: Migrate Code mode

**Files:**
- Move: `src/client/code/components/` → `src/client/lilka/modes/code/components/`
- Move: `src/client/code/contexts/` → `src/client/lilka/modes/code/contexts/`
- Move: `src/client/code/hooks/` → `src/client/lilka/modes/code/hooks/`
- Move: `src/client/code/constants/` → `src/client/lilka/modes/code/constants/`
- Modify: `src/client/lilka/modes/code/CodeView.tsx`
- Modify: `src/client/lilka/App.tsx` (elevate EditorProvider, TerminalProvider, ProjectProvider)

- [ ] **Step 1: Move code app directories**

```bash
cp -r src/client/code/components/ src/client/lilka/modes/code/components/
cp -r src/client/code/contexts/ src/client/lilka/modes/code/contexts/
cp -r src/client/code/hooks/ src/client/lilka/modes/code/hooks/
cp -r src/client/code/constants/ src/client/lilka/modes/code/constants/
```

- [ ] **Step 2: Fix imports in moved code files**

All files in `src/client/lilka/modes/code/` that reference `@/client/shared/` need to be updated to reference the new locations within `src/client/lilka/`.

The import paths change:
- `@/client/shared/contexts/AuthContext` → `@/client/lilka/contexts/AuthContext`
- `@/client/shared/service` → `@/client/lilka/service`
- `@/client/shared/tokens/tokens.css` → `@/client/lilka/tokens/tokens.css`
- `@/client/shared/components/atoms` → `@/client/lilka/components/atoms`
- `@/client/shared/components/molecules` → `@/client/lilka/components/molecules`
- `@/client/shared/hooks` → `@/client/lilka/hooks`
- `@/client/shared/types` → `@/client/lilka/types`
- `@/client/shared/utils` → `@/client/lilka/utils`
- `@/client/shared/constants` → `@/client/lilka/constants`

Run to find all affected files:
```bash
grep -r "@/client/shared/" src/client/lilka/modes/code/ --include="*.ts" --include="*.tsx" -l
```

Update each file. Also fix relative imports that referenced `../../../` patterns pointing outside to `shared/`.

- [ ] **Step 3: Elevate Code contexts to App.tsx**

Modify `src/client/lilka/App.tsx` to include Code's providers above AppShell:

```tsx
import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { TRPCProvider } from './service';
import { ProjectProvider } from './modes/code/contexts/ProjectContext';
import { EditorProvider } from './modes/code/contexts/EditorContext';
import { TerminalProvider } from './modes/code/contexts/TerminalContext';
import { AppShell } from './components/shell/AppShell';

export function App() {
  return (
    <TRPCProvider>
      <AuthProvider>
        <AppModeProvider>
          <ProjectProvider>
            <EditorProvider>
              <TerminalProvider>
                <AppShell />
              </TerminalProvider>
            </EditorProvider>
          </ProjectProvider>
        </AppModeProvider>
      </AuthProvider>
    </TRPCProvider>
  );
}
```

- [ ] **Step 4: Update CodeView.tsx to render the actual Workspace**

Replace `src/client/lilka/modes/code/CodeView.tsx`:

```tsx
import { Workspace } from './components/pages/Workspace/Workspace';

export default function CodeView() {
  return <Workspace />;
}
```

Note: The `Workspace` component from code does NOT wrap itself in providers (ProjectProvider, EditorProvider, TerminalProvider) — those are now in App.tsx. The code's `Workspace` component directly uses the contexts via hooks (`useProject`, `useEditor`), so no wrapper is needed since the providers are above.

- [ ] **Step 5: Verify Code mode renders correctly**

Run: `npx vite --config src/client/lilka/vite.config.ts`
Expected:
- Switch to Code mode
- The IDE layout appears with activity bar, editor area, terminal panel
- The folder input prompt shows (since no project root is set)
- Entering a path loads the IDE layout

- [ ] **Step 6: Commit**

```bash
git add src/client/lilka/
git commit -m "feat: migrate code mode into unified app shell"
```

---

## Task 6: Migrate Cowork mode

**Files:**
- Move: `src/client/cowork/components/` → `src/client/lilka/modes/cowork/components/`
- Move: `src/client/cowork/hooks/` → `src/client/lilka/modes/cowork/hooks/`
- Modify: `src/client/lilka/modes/cowork/CoworkView.tsx`
- Modify: `src/client/lilka/App.tsx` (elevate WorkspaceProvider)

- [ ] **Step 1: Move cowork app directories**

```bash
cp -r src/client/cowork/components/ src/client/lilka/modes/cowork/components/
cp -r src/client/cowork/hooks/ src/client/lilka/modes/cowork/hooks/
```

- [ ] **Step 2: Fix imports in moved cowork files**

Same pattern as Task 5 Step 2. Update all `@/client/shared/` references:

```bash
grep -r "@/client/shared/" src/client/lilka/modes/cowork/ --include="*.ts" --include="*.tsx" -l
```

Replace:
- `@/client/shared/contexts/AuthContext` → `@/client/lilka/contexts/AuthContext`
- `@/client/shared/service` → `@/client/lilka/service`
- `@/client/shared/components/atoms` → `@/client/lilka/components/atoms`
- `@/client/shared/components/molecules` → `@/client/lilka/components/molecules`
- `@/client/shared/hooks` → `@/client/lilka/hooks`
- `@/client/shared/types` → `@/client/lilka/types`
- `@/client/shared/utils` → `@/client/lilka/utils`
- `@/client/shared/constants` → `@/client/lilka/constants`

- [ ] **Step 3: Elevate WorkspaceProvider to App.tsx**

Modify `src/client/lilka/App.tsx`:

```tsx
import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { TRPCProvider } from './service';
import { ProjectProvider } from './modes/code/contexts/ProjectContext';
import { EditorProvider } from './modes/code/contexts/EditorContext';
import { TerminalProvider } from './modes/code/contexts/TerminalContext';
import { WorkspaceProvider } from './modes/cowork/components/pages/Workspace/WorkspaceContext';
import { AppShell } from './components/shell/AppShell';

export function App() {
  return (
    <TRPCProvider>
      <AuthProvider>
        <AppModeProvider>
          <ProjectProvider>
            <EditorProvider>
              <TerminalProvider>
                <WorkspaceProvider>
                  <AppShell />
                </WorkspaceProvider>
              </TerminalProvider>
            </EditorProvider>
          </ProjectProvider>
        </AppModeProvider>
      </AuthProvider>
    </TRPCProvider>
  );
}
```

- [ ] **Step 4: Update CoworkView.tsx**

Replace `src/client/lilka/modes/cowork/CoworkView.tsx`:

```tsx
import { WorkspaceContent } from './components/pages/Workspace/Workspace';

export default function CoworkView() {
  return <WorkspaceContent />;
}
```

Note: We import `WorkspaceContent` (not `Workspace`) because `Workspace` wraps itself in `WorkspaceProvider`, but that provider is now elevated to App.tsx. `WorkspaceContent` is the inner component that directly uses the context.

- [ ] **Step 5: Verify Cowork mode renders correctly**

Run: `npx vite --config src/client/lilka/vite.config.ts`
Expected:
- Switch to Cowork mode
- The 3-column layout appears (left sidebar, center workspace, right sidebar)
- Agents dashboard loads as default panel
- Switching between panels works via left sidebar

- [ ] **Step 6: Verify mode switching preserves state**

1. Open Code mode, enter a project path
2. Switch to Cowork mode, navigate to Skills dashboard
3. Switch back to Code mode — project path should still be set
4. Switch back to Cowork — Skills dashboard should still be active

- [ ] **Step 7: Commit**

```bash
git add src/client/lilka/
git commit -m "feat: migrate cowork mode into unified app shell"
```

---

## Task 7: Create Chat mode (extracted from cowork)

**Files:**
- Modify: `src/client/lilka/modes/chat/ChatView.tsx`
- Create: `src/client/lilka/modes/chat/ChatView.css`

The Chat mode reuses the `AgentHistorySidebar` component that currently lives in the cowork right sidebar, but renders it as a full-width centered chat experience.

- [ ] **Step 1: Create ChatView.css**

```css
.chat-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--surface-basis);
}

.chat-view__container {
  flex: 1;
  display: flex;
  justify-content: center;
  overflow: hidden;
}

.chat-view__panel {
  width: 100%;
  max-width: 800px;
  height: 100%;
}
```

- [ ] **Step 2: Create ChatView.tsx**

```tsx
import { AgentHistorySidebar } from '../cowork/components/organisms/ChatThread/AgentHistorySidebar';
import './ChatView.css';

export default function ChatView() {
  return (
    <div className="chat-view">
      <div className="chat-view__container">
        <div className="chat-view__panel">
          <AgentHistorySidebar />
        </div>
      </div>
    </div>
  );
}
```

Note: This reuses the existing chat component. Since `WorkspaceProvider` is elevated to App.tsx, the sidebar input ref and chat state work across modes.

- [ ] **Step 3: Verify Chat mode works**

Run: `npx vite --config src/client/lilka/vite.config.ts`
Expected:
- Switch to Chat mode
- Full-width chat interface appears, centered on screen
- Chat input at bottom works
- Messages render correctly

- [ ] **Step 4: Commit**

```bash
git add src/client/lilka/modes/chat/
git commit -m "feat: add Chat mode using existing chat component"
```

---

## Task 8: Create Management mode (extracted from cowork)

**Files:**
- Modify: `src/client/lilka/modes/management/ManagementView.tsx`
- Create: `src/client/lilka/modes/management/ManagementView.css`

The Management mode reuses the cowork panel system but shows only management-related panels (agents, agencies, skills, commands, triggers).

- [ ] **Step 1: Create ManagementView.css**

```css
.management-view {
  display: flex;
  height: 100%;
  background: var(--surface-basis);
}

.management-view__sidebar {
  width: 220px;
  flex-shrink: 0;
  border-right: 1px solid var(--outline-variant);
  padding: var(--spacing-4);
  display: flex;
  flex-direction: column;
  gap: var(--spacing-1);
}

.management-view__content {
  flex: 1;
  overflow: auto;
}

.management-view__nav-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-2);
  padding: var(--spacing-2) var(--spacing-3);
  border-radius: var(--radius-lg);
  border: none;
  background: none;
  color: var(--on-surface-variant);
  font-size: var(--text-sm);
  font-family: var(--font-family-base);
  cursor: pointer;
  text-align: left;
  width: 100%;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.management-view__nav-item:hover {
  background: var(--surface-container-high);
  color: var(--on-surface);
}

.management-view__nav-item--active {
  background: var(--accent-container);
  color: var(--accent-hover);
}

.management-view__nav-label {
  font-size: var(--text-xs);
  color: var(--on-surface-variant);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: var(--spacing-4) var(--spacing-3) var(--spacing-2);
}
```

- [ ] **Step 2: Create ManagementView.tsx**

```tsx
import { useState } from 'react';
import { AgentsDashboard } from '../cowork/components/organisms/AgentsDashboard/AgentsDashboard';
import { AgenciesDashboard } from '../cowork/components/organisms/AgenciesDashboard/AgenciesDashboard';
import { SkillsDashboard } from '../cowork/components/organisms/SkillsDashboard/SkillsDashboard';
import { CommandsDashboard } from '../cowork/components/organisms/CommandsDashboard/CommandsDashboard';
import { TriggersDashboard } from '../cowork/components/organisms/TriggersDashboard/TriggersDashboard';
import './ManagementView.css';

type ManagementPanel = 'agents' | 'agencies' | 'skills' | 'commands' | 'triggers';

interface NavItem {
  id: ManagementPanel;
  label: string;
  icon: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'agents', label: 'Agents', icon: '🤖' },
  { id: 'agencies', label: 'Agencies', icon: '🏢' },
  { id: 'skills', label: 'Skills', icon: '⚡' },
  { id: 'commands', label: 'Commands', icon: '⌘' },
  { id: 'triggers', label: 'Triggers', icon: '⏰' },
];

const PANEL_COMPONENTS: Record<ManagementPanel, React.FC> = {
  agents: AgentsDashboard,
  agencies: AgenciesDashboard,
  skills: SkillsDashboard,
  commands: CommandsDashboard,
  triggers: TriggersDashboard,
};

export default function ManagementView() {
  const [activePanel, setActivePanel] = useState<ManagementPanel>('agents');
  const ActiveComponent = PANEL_COMPONENTS[activePanel];

  return (
    <div className="management-view">
      <nav className="management-view__sidebar">
        <div className="management-view__nav-label">Management</div>
        {NAV_ITEMS.map(item => (
          <button
            key={item.id}
            className={`management-view__nav-item ${activePanel === item.id ? 'management-view__nav-item--active' : ''}`}
            onClick={() => setActivePanel(item.id)}
          >
            <span>{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>
      <div className="management-view__content">
        <ActiveComponent />
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Verify Management mode works**

Run: `npx vite --config src/client/lilka/vite.config.ts`
Expected:
- Switch to Management mode
- Left nav sidebar shows Agents, Agencies, Skills, Commands, Triggers
- Default panel is Agents dashboard
- Clicking nav items switches the center content
- Each dashboard renders its data correctly

- [ ] **Step 4: Commit**

```bash
git add src/client/lilka/modes/management/
git commit -m "feat: add Management mode with dedicated nav sidebar"
```

---

## Task 9: Update package.json scripts and cleanup

**Files:**
- Modify: `package.json`
- Delete: `src/client/shared/` (entire directory)
- Delete: `src/client/code/main.tsx`, `src/client/code/index.html`, `src/client/code/vite.config.ts`, `src/client/code/config.ts`
- Delete: `src/client/cowork/main.tsx`, `src/client/cowork/index.html`, `src/client/cowork/vite.config.ts`, `src/client/cowork/config.ts`

- [ ] **Step 1: Update package.json scripts**

Replace the old dev/build scripts:

Old:
```json
"start:cowork:dev": "concurrently \"bun run start:server:dev\" \"bun run start:client:cowork:dev\"",
"start:code:dev": "concurrently \"bun run start:server:dev\" \"bun run start:client:code:dev\"",
"start:client:cowork:dev": "vite --config src/client/cowork/vite.config.ts",
"start:client:code:dev": "vite --config src/client/code/vite.config.ts",
"build:client:cowork:dev": "vite build --config src/client/cowork/vite.config.ts",
"build:client:code:dev": "vite build --config src/client/code/vite.config.ts",
```

New:
```json
"start:dev": "concurrently \"bun run start:server:dev\" \"bun run start:client:dev\"",
"start:client:dev": "vite --config src/client/lilka/vite.config.ts",
"build:client": "vite build --config src/client/lilka/vite.config.ts",
```

Keep `start:server:dev` unchanged.

- [ ] **Step 2: Delete old entry points**

```bash
rm src/client/code/main.tsx src/client/code/index.html src/client/code/vite.config.ts src/client/code/config.ts
rm src/client/cowork/main.tsx src/client/cowork/index.html src/client/cowork/vite.config.ts src/client/cowork/config.ts
```

- [ ] **Step 3: Delete old shared directory**

```bash
rm -rf src/client/shared/
```

- [ ] **Step 4: Remove old code/ and cowork/ directories (now empty except moved content)**

After moving components/contexts/hooks in Tasks 5 and 6, the original directories under `src/client/code/` and `src/client/cowork/` should be empty or contain only the files that were already moved. Clean up any remaining empty directories:

```bash
# Remove the now-empty source directories (contents already copied to lilka/modes/)
rm -rf src/client/code/
rm -rf src/client/cowork/
```

- [ ] **Step 5: Verify the unified app starts and all modes work**

Run: `bun run start:dev`
Expected:
- Server starts on port 3000
- Client starts on port 5173
- All 4 modes work: Code, Chat, Cowork, Management
- Mode switching preserves state
- tRPC calls work (agents load, etc.)

- [ ] **Step 6: Verify build succeeds**

Run: `bun run build:client`
Expected: Build completes with output in `dist/`

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: complete unified app shell migration, remove old entry points"
```

---

## Task 10: Add .superpowers to .gitignore

**Files:**
- Modify: `.gitignore`

- [ ] **Step 1: Add .superpowers to gitignore**

Add to `.gitignore`:
```
.superpowers/
```

- [ ] **Step 2: Commit**

```bash
git add .gitignore
git commit -m "chore: add .superpowers to gitignore"
```
