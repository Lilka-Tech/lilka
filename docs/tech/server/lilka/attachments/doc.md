# attachments

## Stack
- Node `fs/promises` for local writes and reads
- Node `crypto` for SHA-256 metadata
- TypeORM for attachment metadata
- Zod DTO limits for base64 upload size

## Environment Variables
None.

## External Integrations
Local filesystem only. Files are stored under `~/.lilka/attachments/<uuid>/<filename>`.

## Ports Used
None.
