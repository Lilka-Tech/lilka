# Work Browser agent integration

Project-scoped embedded browser control for agents: same session/cookies as the user’s Work Browser panel, driven from the NestJS server over a loopback HTTP bridge (mirrors `~/.lilka/cursor-overlay-bridge.json` and the Computer Use overlay bridge).

## Loopback bridge

On desktop startup, Electron main binds an ephemeral port, protects `POST /work-browser` with `x-lilka-work-browser-token`, and writes:

`~/.lilka/work-browser-bridge.json` → `{ host, port, token }` (mode `0600`).

The server resolves the bridge via `WorkBrowserHttpAdapter`:

- env override: `LILKA_WORK_BROWSER_HOST`, `LILKA_WORK_BROWSER_PORT`, `LILKA_WORK_BROWSER_TOKEN`
- otherwise read the JSON file (`workBrowserBridgeConfigPath`)

If no bridge is reachable, all `work_browser_*` tools return a stable failure object (not a thrown stack trace):

```json
{
  "error": "Work Browser bridge is unavailable",
  "code": "bridge_unavailable",
  "hint": "Open Lilka desktop, load a project workspace, and open the Work Browser panel at least once."
}
```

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
- **Tools:** `work_browser_list_tabs`, `work_browser_open_tab`, `work_browser_focus_tab`, `work_browser_navigate`, `work_browser_snapshot`, `work_browser_screenshot`, `work_browser_click`, `work_browser_type`, `work_browser_list_page_tools`, `work_browser_call_page_tool`.
- **Permission constants:** `WORK_BROWSER_READ_TOOLS` and `WORK_BROWSER_ACTUATION_TOOLS` in `work-browser.constants.ts`.

Every execute path requires an **active project workspace** (`projectId` from conversation scope / `__activeProjectId`).

## Tool permissions (read vs actuation)

Work Browser follows the same opt-in model as **Computer Use**: tools are not bulk-granted by `WorkspaceToolsPermissionsSeed`. Split permissions by `readOnly` on each tool definition:

| Class | `readOnly` | Tool names (see constants) | Default for **lilkagent** |
|-------|------------|----------------------------|---------------------------|
| **Read / observe** | `true` | `WORK_BROWSER_READ_TOOLS` — list tabs, snapshot, screenshot, list page tools | Granted when the project **lilkagent** is created or ensured (`ProjectLilkagentSeedService`) |
| **Actuation** | absent / `false` | `WORK_BROWSER_ACTUATION_TOOLS` — open/focus tab, navigate, click, type, call page tool | **Not** granted by default; enable per agent in tool-call permissions when the user wants the agent to drive the browser |

Grant actuation tools only when the user accepts browser automation risk (navigation, form input, WebMCP side effects). Read tools still require Lilka desktop and a registered Work Browser tab at runtime; permissions alone do not start the bridge.

## Dual interaction mode

Agents should pick the mode that matches what the page exposes:

| Mode | When | Tools |
|------|------|--------|
| **WebMCP** | Page registers `navigator.modelContext` tools | `work_browser_list_page_tools` → `work_browser_call_page_tool` |
| **Snapshot / refs** | Generic DOM or no page tools | `work_browser_snapshot` (`interactive=true` first) → `work_browser_click` / `work_browser_type` |

Snapshot mode returns a compact accessibility tree with stable refs (`e1`, `e2`, …). Refs are invalid after navigation; take a fresh snapshot after each action. Use `work_browser_screenshot` when visual confirmation is needed.

### WebMCP confirm gate

Before executing `call_page_tool`, the bridge blocks tool names matching `/checkout|pay|delete|submit|purchase/i` unless the command includes `confirm: true` (exposed on `work_browser_call_page_tool` after explicit user approval). Otherwise the bridge returns `ok: false` with code `webmcp_confirm_required`.

### Chromium / WebMCP enablement

WebMCP depends on `navigator.modelContext` in the guest webview. Set `LILKA_WORK_BROWSER_WEBMCP=1` before starting Lilka desktop to register the Blink `ModelContext` feature and mark Work Browser guests (`work-browser-webmcp.ts`, wired from `main.ts` / `configureWebviewContents`). Pages without WebMCP should still use snapshot/ref mode.

### Conversation journal

Each bridge command executed during an active generation run is appended to the execution journal as a `stream-event` with `eventType: "work-browser-command"` (project id, command name, tab id, ok/code). This complements the coarser `work_browser_*` tool-call parts in the conversation stream.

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
| Read/actuation lists | `src/server/lilka/tools/outbound/tools/system/work-browser/work-browser.constants.ts` |
| Bridge config contract | `src/server/lilka/tools/domain/contracts/work-browser-bridge-config.ts` |

Mirror reference for overlay bridging: `src/server/lilka/tools/outbound/tools/system/computer-use/README.md`.
