# Hostinger VPS

This deployment targets a single Hostinger **VPS** (Virtual Private Server).

- One VPS runs Docker Compose.
- Containers join two bridge networks: `app` for processes that need host access and `internal` for Redis and service-to-service traffic.
- Only the Platform API (`127.0.0.1:3001`) and coding-agents API (`127.0.0.1:3003`) publish loopback ports. A host-level reverse proxy is responsible for TLS and public hostnames; it is intentionally not part of this repository yet.
- Postgres and Redis stay on the private Docker network or on a managed database reachable by the VPS. Do not expose them publicly.
- Runner: one container (and queue/vault/artifact partition) per tenant. Keep `CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false` on shared runners.
- Backups: Postgres logical dump plus artifact/vault volume snapshots. Run a restore drill before production.
