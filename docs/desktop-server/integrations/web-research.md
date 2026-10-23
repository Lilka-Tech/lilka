# Web research tools (`web_search`, `web_fetch`)

Builtin read-only system tools for public web research inside Lilka agents.

## Tools

| Tool | Purpose |
|------|---------|
| `web_search` | Ranked titles, URLs, and snippets from a configured search backend |
| `web_fetch` | Fetch a public URL and return readable text extracted from HTML |

Typical flow: `web_search` → pick a URL → `web_fetch` for full page text.

## Configuration

### Search (`web_search`)

| Variable | Default | Description |
|----------|---------|-------------|
| `LILKA_WEB_SEARCH_PROVIDER` | `auto` | `searxng`, `duckduckgo_html`, `disabled`, or `auto` |
| `LILKA_SEARXNG_BASE_URL` | — | SearXNG base URL (recommended) |
| `LILKA_WEB_SEARCH_MAX_RESULTS` | `8` | Default result cap (1–20) |
| `LILKA_WEB_SEARCH_TIMEOUT_MS` | `15000` | Search request timeout |
| `LILKA_WEB_SEARCH_RATE_LIMIT_PER_MIN` | `20` | Per-principal/conversation limit |
| `LILKA_WEB_SEARCH_USER_AGENT` | `LilkaBot/1.0 (+https://lilka.dev)` | Outbound User-Agent |
| `LILKA_WEB_SEARCH_REDACT_LOGS` | `false` | Omit query text from info logs when `true` |

### Fetch (`web_fetch`)

| Variable | Default | Description |
|----------|---------|-------------|
| `LILKA_WEB_FETCH_DISABLED` | `false` | Set `true` to disable fetches |
| `LILKA_WEB_FETCH_MAX_CHARS` | `32000` | Extracted text limit |
| `LILKA_WEB_FETCH_TIMEOUT_MS` | `20000` | Fetch timeout |
| `LILKA_WEB_FETCH_RATE_LIMIT_PER_MIN` | `30` | Per-principal/conversation limit |
| `LILKA_WEB_FETCH_USER_AGENT` | inherits search UA | Outbound User-Agent |

## Permissions and Console selection

Both tools are synced into the tool catalog (group **System**) and appear in the agent **Skills / Tools** capability picker when persisted metadata exists.

Default workspace agents and project **lilkagent** receive automatic grants on bootstrap/ensure. Any other agent can enable `web_search` and `web_fetch` explicitly in the Console.

## Security

- Fetch and search egress targets are validated; private/loopback/metadata hosts are blocked (including DNS resolution for configured SearXNG hosts and fetch URLs).
- Result URLs must use `http:` or `https:`.
- Rate limits apply independently per tool.

## Cloud harness

- `web_search`: SearXNG JSON only; requires `LILKA_SEARXNG_BASE_URL` and allowlisted host.
- `web_fetch`: GET allowlisted HTTPS URL; returns truncated HTML body.

## Local validation

```bash
bun test test/unit/server/lilka/tools test/unit/server/lilka/modules/tools/outbound/ports/tools/web-research.registry.test.ts test/integration/server/lilka/tools/web-research.integration.test.ts
```

Optional live smoke (network):

```bash
LILKA_WEB_RESEARCH_LIVE=1 bun test test/smoke/server/lilka/tools/web-research-live.smoke.test.ts
```
