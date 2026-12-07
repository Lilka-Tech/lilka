# Lilka infrastructure

Runtime infrastructure lives here. Developer tooling, native build helpers and repository scripts stay under `src/infrastructure/`; repository configs live at the repository root.

## Layout

- `docker/` — production and local Dockerfiles plus compose stacks.
- `env/` — one environment file per service. Copy each `*.example` and keep real files out of Git.
- `postgres/` — database roles and bootstrap SQL.
- `observability/` — Prometheus, Loki, Grafana and OpenTelemetry.
- `nativeblocks/` — optional self-hosted Nativeblocks Core API/Studio for authoring frames.
- `hostinger/` — single-VPS deployment notes and firewall expectations.

## Hostinger VPS deployment

1. Provision one VPS and point DNS records to it.
2. Copy `src/infrastructure/deploy/env/*.env.example` to `stack.env`, `api.env`, `coding-agents.env`, `runner.env` and fill secrets.
3. Build and push `lilka-api` and `lilka-coding-agents` images.
4. Run `docker compose --env-file src/infrastructure/deploy/env/stack.env -f src/infrastructure/deploy/docker/compose.hostinger.yml up -d`. The one-shot `lilka-migrate` service runs migrations before the API, coding-agents API and runner start.
5. Validate `/health` and `/ready` on both apps.
6. Put a host-level reverse proxy in front of `127.0.0.1:3001` and `127.0.0.1:3003` when TLS/public hostnames are needed. It is not included here yet.

Application containers do not bind public ports. Only loopback ports are published for the host proxy.
