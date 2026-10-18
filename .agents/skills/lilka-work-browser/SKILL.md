---
name: lilka-work-browser
description: Use when an agent must read or act on the Lilka desktop Work Browser (project browser profile, tabs, WebMCP, DOM snapshot, screenshots).
---

# Lilka Work Browser

The Work Browser is the embedded, **project-scoped** browser in Lilka desktop (`persist:lilka-project-browser:{projectId}`). It shares cookies and storage with the user's project profile, not a headless CLI.

Tools are prefixed with `work_browser_` and require an **active project workspace**. Grant the `work_browser` tool group to the agent.

## Choose the mode

1. **WebMCP (structured)** — `work_browser_list_page_tools` then `work_browser_call_page_tool` when native WebMCP is enabled and the page registers tools through `navigator.modelContext`. Lilka uses Chromium’s native `navigator.modelContextTesting.listTools()` / `executeTool(name, JSON)` client API; never inject a replacement API or invent tools. This experimental feature defaults OFF, requires explicit opt-in in the browser toolbar, and takes effect after restarting Lilka. If listing reports `feature_disabled`, `runtime_or_page_api_unavailable`, or `listing_api_unavailable`, use the DOM fallback and report the exact reason.
2. **Free navigation (DOM/a11y)** — `work_browser_snapshot` (prefer `interactive: true` first), then `work_browser_click` / `work_browser_type` using the exact opaque refs returned by that snapshot.
3. **Visual evidence** — `work_browser_screenshot` when layout or color matters.

Always call `work_browser_list_tabs` when the user refers to an open tab or the current page.

## Snapshot rules

- Ref ids come only from the latest snapshot for the same project and tab; a newer snapshot or navigation invalidates them. Never construct or shorten a ref. If a ref is stale or its element was detached, take a fresh snapshot.
- Type only into enabled text fields, textareas or contenteditable targets. A body/div container is not a text field.
- Re-snapshot after every action before the next click/type.
- Do not truncate the tree in code; request a narrower scope only if the product adds scoped snapshots later.

## Tab management

- `work_browser_open_tab` for new URLs; `work_browser_navigate` to change the active (or specified) tab.
- The user may already have tabs open — list before opening duplicates.

## Safety

- Prefer structured WebMCP when tools exist. Sensitive names require `confirm: true` only after the user approves the action; a tool being registered does not authorize destructive actions.
- List again after navigation or unregister. Tools belong to the current document; old tool names and DOM refs do not survive navigation. Native results are JSON-decoded with a 256 KiB limit; failure is not success.
- Ask the user before submitting credentials or payments if autofill is insufficient.
