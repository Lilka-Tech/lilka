# marketplace-proxy

## Stack
- NestJS
- nestjs-trpc
- zod (schema mirroring)
- undici (via `HttpPort`)

## Environment Variables
- `MARKETPLACE_API_URL` — base URL of the standalone marketplace server
  (default `http://localhost:3001`).

## External Integrations
- Marketplace tRPC server at `${MARKETPLACE_API_URL}/trpc/listingRouter.*`.

## Ports Used
- `HttpPort` (GET/POST for tRPC HTTP calls)
