# Marketplace Proxy

## Stack
- NestJS + nestjs-trpc
- Zod (schema mirroring of marketplace DTOs)
- `HttpPort` (undici)

## Environment Variables
- `MARKETPLACE_API_URL` — marketplace server URL (default `http://localhost:3001`).

## External Integrations
- Standalone marketplace tRPC server (`listingRouter.*` procedures over HTTP).

## Ports Used
- `HttpPort` for all outbound calls.
