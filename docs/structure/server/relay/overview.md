# Relay Server

## Purpose
Standalone NestJS server that relays mobile requests to the Lilka workspace.

## Module Map

| Module | Purpose |
|--------|---------|
| (root) | Device registration, pairing, session management, and procedure proxying |

## Cross-Module Dependencies
- None. The relay server is a standalone application.

## Shared Infrastructure Used
- tRPC (nestjs-trpc) for API communication
- Pino for structured logging
