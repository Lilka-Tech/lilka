# Lilka Client

## Stack
- **React 19** — UI framework
- **Vite** — build tool and dev server
- **TypeScript** — type safety
- **tRPC React Query** — server communication
- **TanStack React Query** — data fetching and caching
- **Auth0 SPA SDK** — authentication
- **Tailwind CSS** — utility-first styling with design tokens
- **React Markdown** — markdown rendering for AI responses
- **Monaco Editor** — code editor component
- **xterm.js** — terminal component
- **dnd-kit** — drag and drop (Kanban boards)
- **Allotment** — resizable split panels

## Design Tokens
CSS custom properties for colors, spacing, typography, borders, and component-specific tokens defined in `tokens.css`.

## Build
- **Dev**: `vite --config src/client/lilka/vite.config.ts`
- **Build**: `vite build --config src/client/lilka/vite.config.ts`
- **Output**: `dist/client/lilka/` (static files)

## Auth
- Auth0 SPA SDK for authentication
- JWT token attached to all tRPC requests via Authorization header
- Global auth guard on server side
