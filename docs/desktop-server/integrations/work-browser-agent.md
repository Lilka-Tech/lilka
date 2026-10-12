# Work Browser agent integration

Project-scoped embedded browser control for agents: same session/cookies as the user’s Work Browser panel, driven from the NestJS server over a loopback HTTP bridge (mirrors `~/.lilka/cursor-overlay-bridge.json` and the Computer Use overlay bridge).

## Loopback bridge

On desktop startup, Electron main binds an ephemeral port, protects `POST /work-browser` with `x-lilka-work-browser-token`, and writes:

`~/.lilka/work-browser-bridge.json` → `{ host, port, token }` (mode `0600`).

The server resolves the bridge via `WorkBrowserHttpAdapter`:

- env override: `LILKA_WORK_BROWSER_HOST`, `LILKA_WORK_BROWSER_PORT`, `LILKA_WORK_BROWSER_TOKEN`
- otherwise read the JSON file (`workBrowserBridgeConfigPath`)

If no bridge is reachable, all `work_browser_*` tools fail fast with an availability error.

```
NestJS (tools)                         Electron main
────────────                           ─────────────
WorkBrowserToolsProvider
 └─ WorkBrowserPort
      └─ WorkBrowserHttpAdapter ─POST /work-browser─▶ work-browser-bridge
         (~/.lilka/work-browser-bridge.json)              └─ executeWorkBrowserCommand
                                                              └─ WebContents + tab registry
```

Bridge commands map 1:1 to port methods: `list_tabs`, `open_tab`, `navigate`, `snapshot`, `screenshot`, `click`, `type`, `list_page_tools`, `call_page_tool`. Tab-scoped commands accept optional `tabId` (default: active tab for `projectId`).

## Tool group and names

- **Group slug:** `work_browser` (`WORK_BROWSER_TOOL_GROUP`, seeded in tool groups).
- **Tools:** `work_browser_list_tabs`, `work_browser_open_tab`, `work_browser_navigate`, `work_browser_snapshot`, `work_browser_screenshot`, `work_browser_click`, `work_browser_type`, `work_browser_list_page_tools`, `work_browser_call_page_tool`.

Every execute path requires an **active project workspace** (`projectId` from conversation scope / `__activeProjectId`). Tools are included in the agent tool set like other system groups; permissions follow normal tool-call policy.

## Dual interaction mode

Agents should pick the mode that matches what the page exposes:

| Mode | When | Tools |
|------|------|--------|
| **WebMCP** | Page registers `navigator.modelContext` tools | `work_browser_list_page_tools` → `work_browser_call_page_tool` |
| **Snapshot / refs** | Generic DOM or no page tools | `work_browser_snapshot` (`interactive=true` first) → `work_browser_click` / `work_browser_type` |

Snapshot mode returns a compact accessibility tree with stable refs (`e1`, `e2`, …). Refs are invalid after navigation; take a fresh snapshot after each action. Use `work_browser_screenshot` when visual confirmation is needed.

Supporting tools: `work_browser_list_tabs`, `work_browser_open_tab`, `work_browser_navigate`.

## Runtime requirements

1. **Lilka desktop (Electron)** — bridge runs in main; headless/server-only installs cannot drive Work Browser.
2. **Project workspace** — conversation must be bound to a project; commands are keyed by `projectId`.
3. **Registered tabs** — `WorkBrowserPanel` registers live webviews via `electronAPI.registerWorkBrowserTab` (IPC → `work-browser-tab-registry`). Until at least one tab exists for the project, bridge commands return `no_tab`. Opening the project browser panel and loading tabs is required once per session.

Partition isolation uses the project browser profile (`workBrowserPartition`); agent navigation does not share cookies with the system browser.

## Key files

| Layer | Path |
|-------|------|
| Bridge (main) | `src/client/lilka/electron/work-browser-bridge.ts` |
| Tab registry | `src/client/lilka/electron/work-browser-tab-registry.ts` |
| UI registration | `src/client/lilka/features/projects/views/browser/WorkBrowserPanel.tsx` |
| Server adapter | `src/server/lilka/tools/outbound/adapters/work-browser-http.adapter.ts` |
| Tool definitions | `src/server/lilka/tools/outbound/tools/system/work-browser/work-browser.tools.ts` |
| Bridge config contract | `src/server/lilka/tools/domain/contracts/work-browser-bridge-config.ts` |

Mirror reference for overlay bridging: `src/server/lilka/tools/outbound/tools/system/computer-use/README.md`.
