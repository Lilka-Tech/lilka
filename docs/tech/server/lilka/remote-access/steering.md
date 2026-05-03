# Remote Access

## Stack
- No additional libraries beyond the standard stack (NestJS, Zod, Pino)
- Uses Node.js `crypto` for pairing code and UUID generation

## Environment Variables
- `RELAY_BASE_URL` — internal relay server URL
- `RELAY_PUBLIC_BASE_URL` — public-facing relay URL for mobile pairing links

## External Integrations
- Relay server (separate NestJS app on port 3002)

## Ports Used
- None. Uses in-memory state for challenges and sessions.
