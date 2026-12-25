---
name: lilka-work-browser
description: Use when automating the project-scoped Lilka Work Browser (lilka-work-browser) via WebMCP page tools,
  snapshot/ref fallback, screenshots, or desktop bridge checks.
id: lilka-work-browser
---

# How to automate Lilka Work Browser

Works inside Lilka desktop (Electron) for the active `projectId`, using an isolated project cookie partition.

- **Pick a live tab first:** call `work_browser_list_tabs` to get `tabId` (`no_tab` means the user hasn't opened the Work Browser panel yet). Re-list tabs after `work_browser_open_tab` or `work_browser_navigate`.
- **Try WebMCP tools before touching the DOM:** call `work_browser_list_page_tools`; when a native `navigator.modelContext` tool exists, call `work_browser_call_page_tool`. Pass `confirm: true` only for sensitive mutations (`checkout`, `pay`, `delete`, `submit`, `purchase`) after explicit user approval — never on read-only calls.
- **Fall back to snapshot + refs:** when WebMCP is absent/disabled, call `work_browser_snapshot` (`interactive=true`, with `previousTree` diffing when supported) and interact with fresh refs (`e1`, `e2`...) via `work_browser_click` / `work_browser_type`. Re-snapshot after every navigation or major DOM update.
- **Take screenshots sparingly:** call `work_browser_screenshot` only when layout or visual verification is needed.
- **Report exact results:** include bridge error codes (`no_tab`, `stale_webcontents`, `webmcp_confirm_required`, `execution_failed`), URL, tab, mode (WebMCP vs snapshot), and concrete evidence.
