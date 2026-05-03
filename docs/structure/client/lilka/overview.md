# Lilka Client

## Feature Map

| Feature | Purpose |
|---------|---------|
| console | Agency editor (flow canvas), executions kanban, versions timeline, agents library, marketplace |
| chat | Persisted multimodal conversations with 1-on-1 agents or agencies; streaming + tool calls + share snapshots |
| cowork | Finder-style file browser with persistent mount, live folder refresh, manual reload, and duplicate diff |
| code | Monaco IDE + terminal + LSP with a spec-driven agency chat panel |

## Shared Components
- **atoms** (`components/atoms/`): `Button`, `Chip`, `Dot`, `Kbd`, `Tooltip`, `Icon` (with `iconMap` of ~50 lucide+custom glyphs)
- **molecules** (`components/molecules/`): `Card`, `Field`, `Slider`, `Toggle`, `Row`, `Stat`, `Kv`, `Breadcrumb`, `TopBar`, `StatusChip`, `BlinkDots`, `UserMsg`, `AgentMsg`, `MessageContent`, `AgencyFlowInline`, `ConvItem`, `AgentAgencyPicker`, `AgentNode`, `TerminalNode`, `ParallelContainer`, `EdgePath`, `MiniFlowPreview`, plus legacy `ChatMessage`, `ChatInput`, `ConfirmDialog`, `EmptyState`, `FormField`, `Toast`, `SearchableSelect`, `FileAttachmentChip`
- **organisms** (`components/organisms/`): `FlowCanvas` (with `useFlowLayout`), `InspectorPanel`
- **ui** (`components/ui/`): shadcn primitives (`dialog`, `popover`, `command`, `select`, `switch`, `collapsible`, `skeleton`, `typography`, etc.)

## Global Contexts
- `AuthContext` — Auth0 session
- `AppModeContext` — active mode (`console | chat | cowork | code`) persisted in `localStorage.lilka:mode`
- `TRPCProvider` — React Query + tRPC client
- `SettingsOverlayProvider` — ⌘, shortcut and global event listener for settings modal

## Layouts & Overlays
- `layouts/AppShell` — root router + persistent Cowork surface + `ModeSwitcher` + `SettingsOverlay`
- `layouts/ModeSwitcher` — floating bottom-center pill, syncs `/<mode>` URL with context
- `layouts/ConsoleSidebar` — left rail for the Console mode (nav + agencies list + user footer)
- `overlays/SettingsOverlay` — modal with Models / Providers / MCP / Billing / About tabs

## Provider Stack

```mermaid
graph TD
  App --> GlobalErrorBoundary
  GlobalErrorBoundary --> TRPCProvider
  TRPCProvider --> AuthProvider
  AuthProvider --> BrowserRouter
  BrowserRouter --> AppShell
  AppShell --> AppModeProvider
  AppModeProvider --> SettingsOverlayProvider
  SettingsOverlayProvider --> Routes
  Routes --> ConsolePage
  Routes --> ChatPage
  Routes --> CoworkPage
  Routes --> CodePage
  SettingsOverlayProvider --> ModeSwitcher
```

## Design Tokens
Light-by-default warm-lilac palette in OKLCH (hue 300). Tokens defined in `globals.css` with `--lk-*` namespace (`--lk-bg`, `--lk-fg`, `--lk-accent`, `--lk-ok/run/err/info`, radii, shadows, fonts). Dark variant under `.dark` on `<html>`. shadcn HSL triplets (`--background`, `--primary`, …) repointed to the same palette so shadcn primitives match. Atomic utility classes (`.lk-btn`, `.lk-chip`, `.lk-dot`, `.lk-kbd`, `.lk-i`) are declared globally in the same file.
