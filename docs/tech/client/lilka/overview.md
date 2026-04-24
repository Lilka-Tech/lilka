# Lilka Client

## Stack
- **React 19** — UI framework
- **Vite 8** — build tool and dev server
- **TypeScript** — type safety (strict)
- **React Router 7** — routing
- **tRPC React Query 11** — typed client for server procedures
- **TanStack React Query 5** — data cache & invalidation
- **Auth0 SPA SDK** — authentication
- **Tailwind 3** — utility styling (with shadcn conventions)
- **shadcn/ui** — headless primitives (`dialog`, `popover`, `command`, `select`, `switch`)
- **Radix UI** — underlying shadcn primitives
- **lucide-react** — icon library (mapped through `components/atoms/Icon/iconMap.ts`)
- **react-markdown + remark-gfm** — safe markdown rendering in `AgentMsg`
- **Browser File APIs** — chat attachment upload flow
- **Monaco Editor** — code editor in Code mode
- **xterm / @xterm/addon-fit / @xterm/addon-web-links** — terminal in Code mode
- **@dnd-kit** — drag-drop (Kanban)
- **Allotment** — resizable split panels
- **cmdk** — command palette primitives

## Design Tokens
- Warm-lilac palette in OKLCH (hue 300), defined in `globals.css` with `--lk-*` prefix
- Light by default (`:root`); dark variant under `.dark` class on `<html>` — theme persists in `localStorage.lilka:theme`
- shadcn HSL triplets (`--background`, `--primary`, …) repointed to the same palette
- Atomic utilities (`.lk-btn`, `.lk-chip`, `.lk-dot`, `.lk-kbd`, `.lk-hr`, `.lk-vr`, `.lk-i`) declared globally

## Fonts
- **Inter** (body 400/500/600/700) — loaded via `@import` in `globals.css`
- **JetBrains Mono** (code 400/500/600) — same

## Build
- **Dev**: `bun run start:client:dev` → `vite --config src/client/lilka/vite.config.ts`
- **Build**: `bun run build:client` → `vite build`
- **Output**: `dist/client/lilka/`
- `trpc:generate` regenerates `src/middleware/trpc/server.ts` from the NestJS server

## Auth
- Auth0 SPA SDK wraps the tree via `AuthContext`
- tRPC client attaches JWT to every request

## Routing
- `/` → redirect to `/console`
- `/console/*`, `/chat/*`, `/cowork/*`, `/code/*` — one per mode (each lazy-loaded)
- `/share/:token` — read-only shared conversation snapshot with fork action
- `/foundation`, `/molecules` — visual QA pages for design system
- Fallback → redirect to `/console`
