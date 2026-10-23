# Web search tool (`web_search`)

Builtin read-only system tool that queries a configured search backend and returns ranked titles, URLs, and snippets for agents.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `LILKA_WEB_SEARCH_PROVIDER` | `auto` | `searxng`, `duckduckgo_html`, `disabled`, or `auto` (SearXNG when `LILKA_SEARXNG_BASE_URL` is valid, otherwise DuckDuckGo HTML) |
| `LILKA_SEARXNG_BASE_URL` | — | Base URL of a SearXNG instance (recommended for production) |
| `LILKA_WEB_SEARCH_MAX_RESULTS` | `8` | Default result cap (1–20) |
| `LILKA_WEB_SEARCH_TIMEOUT_MS` | `15000` | Per-request timeout |
| `LILKA_WEB_SEARCH_RATE_LIMIT_PER_MIN` | `20` | Per-principal/conversation limit |
| `LILKA_WEB_SEARCH_USER_AGENT` | `LilkaBot/1.0 (+https://lilka.dev)` | Outbound User-Agent |
| `LILKA_WEB_SEARCH_REDACT_LOGS` | `false` | When `true`, omit query text from info logs |

## SearXNG (recommended)

Example local instance:

```bash
docker run -d --name searxng -p 8080:8080 searxng/searxng
```

Then set:

```bash
export LILKA_SEARXNG_BASE_URL=http://127.0.0.1:8080
export LILKA_WEB_SEARCH_PROVIDER=searxng
```

Private/metadata destinations for the configured SearXNG host are blocked via DNS checks before each request.

## Permissions

`web_search` is granted automatically to default workspace agents (same bootstrap path as other default tool grants) and to project **lilkagent** on ensure. Other agents can receive the tool via Console tool-call permissions.

## Privacy

Search queries are sent from the Lilka server process to the configured provider. Use a self-hosted SearXNG instance when queries must not leave your infrastructure.

## Cloud harness

When `web_search` is listed in a harness `manifest.yaml` tools array, execution uses SearXNG JSON only and requires both `LILKA_SEARXNG_BASE_URL` and an allowlisted host in `manifest.network.allowHosts`.
