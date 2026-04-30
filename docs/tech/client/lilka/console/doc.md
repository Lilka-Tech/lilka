# console

## Stack
- Shared lilka stack (React 19, tRPC, Tailwind) — no feature-specific libraries
- SVG inline for flow graph edges (Bezier paths, minimap, zoom controls)

## External Dependencies
None beyond the tRPC server.

## Notes
- Appearance Marketplace uses tRPC queries with staleTime caching (30s) for catalog data
- No external dependencies beyond tRPC server — all marketplace data comes from the appearance module backend
