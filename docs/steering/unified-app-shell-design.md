# Unified App Shell with Mode Switcher

**Date:** 2026-04-08
**Status:** Approved

## Summary

Unify lilka-code and lilka-cowork (currently two separate Vite apps on ports 5174 and 5173) into a single application at `src/client/lilka/` with a global mode switcher. The switcher is a compact pill in the top-center header that shows only the active mode and expands inline on hover to reveal all modes.

## Modes

Four modes, extensible for future additions:

| Mode | Purpose | Source |
|------|---------|--------|
| **Code** | IDE — editor, terminal, file explorer | Migrated from `src/client/code/` |
| **Chat** | Conversational interface with agents | New (extracted from cowork's chat sidebar) |
| **Cowork** | Collaborative workspace — tasks, triggers, dashboards | Migrated from `src/client/cowork/` |
| **Management** | CRUD for agents, agencies, skills, commands, triggers, MCP, tools | New (extracted from cowork's dashboard panels) |

## Architecture

### Directory Structure

```
src/client/
├── lilka/                            # Unified app
│   ├── main.tsx                      # Single entry point
│   ├── vite.config.ts                # Single Vite config (port 5173)
│   ├── index.html
│   ├── App.tsx                       # Providers + AppShell
│   │
│   ├── contexts/                     # Global contexts
│   │   ├── AppModeContext.tsx         # Active mode state
│   │   ├── AuthContext.tsx            # From old shared/
│   │   └── ...
│   │
│   ├── components/                   # Global components
│   │   ├── shell/
│   │   │   ├── AppShell.tsx
│   │   │   └── ModeSwitcher/
│   │   │       ├── ModeSwitcher.tsx
│   │   │       └── ModeSwitcher.css
│   │   ├── atoms/                    # From old shared/components
│   │   └── molecules/                # From old shared/components
│   │
│   ├── service/                      # tRPC client (from old shared/)
│   ├── tokens/                       # Design tokens (from old shared/)
│   ├── hooks/                        # Shared hooks (from old shared/)
│   ├── types/                        # Global types
│   │
│   └── modes/
│       ├── code/                     # From src/client/code/
│       │   ├── CodeView.tsx
│       │   ├── components/...
│       │   ├── contexts/...
│       │   └── hooks/...
│       ├── chat/                     # New
│       │   ├── ChatView.tsx
│       │   └── components/...
│       ├── cowork/                   # From src/client/cowork/
│       │   ├── CoworkView.tsx
│       │   ├── components/...
│       │   └── contexts/...
│       └── management/              # New
│           ├── ManagementView.tsx
│           └── components/...
│
└── marketing/                        # Unchanged, separate app
```

### Render Tree

```
App.tsx
  └── Providers (Auth, tRPC, ReactQuery, AppMode)
        └── EditorProvider            ← persists Code state across mode switches
          └── WorkspaceProvider       ← persists Cowork state across mode switches
            └── AppShell
                  ├── Header
                  │     ├── Logo (left)
                  │     ├── ModeSwitcher (center)
                  │     └── UserMenu (right)
                  └── ContentArea
                        ├── <CodeView />        (React.lazy, mode === 'code')
                        ├── <ChatView />        (React.lazy, mode === 'chat')
                        ├── <CoworkView />      (React.lazy, mode === 'cowork')
                        └── <ManagementView />  (React.lazy, mode === 'management')
```

## State Management

### AppModeContext

```typescript
type AppMode = 'code' | 'chat' | 'cowork' | 'management'

interface ModeConfig {
  id: AppMode
  label: string
  icon: React.ReactNode
}

interface AppModeContextValue {
  activeMode: AppMode
  setActiveMode: (mode: AppMode) => void
  availableModes: ModeConfig[]
}
```

### Persistence Strategy — Hybrid

- **Contexts preserve state**: EditorContext (open files, active file, dirty state), WorkspaceContext (active panel, selections), TerminalContext (terminal history) all live above the mode views. They survive mode switches.
- **Components remount**: When switching modes, the previous mode's component tree unmounts and the new one mounts. The component reads persisted state from its context on mount.
- **Ephemeral UI state resets**: Scroll positions, open modals, temporary input values do not persist. This is intentional to avoid stale state bugs.
- **Active mode in localStorage**: `lilka:activeMode` key so page reload returns to the last active mode.

## ModeSwitcher Component

### Behavior

**Collapsed (default):**
- Shows active mode only: `[icon Label ...]`
- `...` is the expand trigger

**Expanded (hover on `...`):**
- Pill grows horizontally with CSS transition (max-width 250ms ease)
- All modes visible side by side: `[icon Code | icon Chat | icon Cowork | icon Mgmt]`
- Active mode has cyan highlight (background + border)
- Inactive modes have muted text

**Collapse:**
- On mouse leave from entire pill: collapse after 300ms delay
- On mode click: switch mode + collapse immediately

### Animation

- Container: `transition: max-width 250ms ease`
- Inactive items: `opacity 0→1`, `translateX(-8px → 0)` with `transition: 200ms ease`

### Accessibility

- `role="tablist"` on pill, `role="tab"` on each mode
- `aria-selected` on active mode
- `aria-expanded` on `...` button
- Arrow key navigation (← →) when focused

## Migration Plan

Five incremental phases. At no point do existing apps stop working until the final cleanup.

### Phase 1 — Scaffold App Shell
- Create `src/client/lilka/` with main.tsx, App.tsx, vite.config.ts, index.html
- Move `src/client/shared/` contents into `src/client/lilka/` (components, contexts, service, tokens, hooks)
- Create AppModeContext, AppShell, ModeSwitcher
- Shell renders placeholders for each mode

### Phase 2 — Migrate Code
- Move `src/client/code/` to `src/client/lilka/modes/code/`
- Create CodeView.tsx wrapping IDELayout with its local providers
- Elevate EditorContext and TerminalContext to App Shell level
- Fix broken imports
- Remove code/main.tsx and code/vite.config.ts

### Phase 3 — Migrate Cowork
- Move `src/client/cowork/` to `src/client/lilka/modes/cowork/`
- Create CoworkView.tsx wrapping MainLayout
- Elevate WorkspaceContext to App Shell level
- Fix broken imports
- Remove cowork/main.tsx and cowork/vite.config.ts

### Phase 4 — Create Chat and Management modes
- Chat: extract existing chat sidebar component from cowork, promote to full-screen view
- Management: extract CRUD panels (agents, agencies, skills, commands, triggers) from cowork
- Both start functional with migrated content; layout refinements come later

### Phase 5 — Cleanup
- Remove `src/client/shared/` (already absorbed)
- Remove old entry points and Vite configs
- Update package.json scripts to single dev/build commands
- Update tRPC proxy in new vite.config.ts

## Build Configuration

### Vite Config

Single config at `src/client/lilka/vite.config.ts`:
- Port 5173
- tRPC proxy to localhost:3000
- Code splitting via React.lazy() — each mode becomes a separate chunk automatically

### Package.json Scripts

```json
{
  "dev": "vite --config src/client/lilka/vite.config.ts",
  "build": "vite build --config src/client/lilka/vite.config.ts",
  "dev:marketing": "vite --config src/client/marketing/vite.config.ts",
  "build:marketing": "vite build --config src/client/marketing/vite.config.ts"
}
```

## Risks and Mitigations

| Risk | Mitigation |
|------|-----------|
| Broken imports after moving folders | Use tsconfig path aliases (`@/`, `@code/`, `@cowork/`) |
| Large bundle with everything together | React.lazy() ensures code splitting per mode |
| Elevated contexts causing unnecessary re-renders | Each provider is memoized; views only re-render on their own state changes |
| Functionality loss during migration | Migrate one mode at a time, validate before proceeding |
