---
name: lilka-work-browser
description: Use when an agent must read or act on the Lilka desktop Work Browser (project browser profile, tabs, WebMCP, DOM snapshot, screenshots).
---

# Lilka Work Browser

The Work Browser is the embedded, **project-scoped** browser in Lilka desktop (`persist:lilka-project-browser:{projectId}`). It shares cookies and storage with the user's project profile, not a headless CLI.

Tools are prefixed with `work_browser_` and require an **active project workspace**. Grant the `work_browser` tool group to the agent.

## Choose the mode

1. **WebMCP (structured)** — `work_browser_list_page_tools` then `work_browser_call_page_tool` when the page exposes `navigator.modelContext`.
2. **Free navigation (DOM/a11y)** — `work_browser_snapshot` (prefer `interactive: true` first), then `work_browser_click` / `work_browser_type` using refs (`e1`, `e2`, …).
3. **Visual evidence** — `work_browser_screenshot` when layout or color matters.

Always call `work_browser_list_tabs` when the user refers to an open tab or the current page.

## Snapshot rules

- Ref ids come only from the latest snapshot; they invalidate after navigation or major DOM changes.
- Re-snapshot after every action before the next click/type.
- Do not truncate the tree in code; request a narrower scope only if the product adds scoped snapshots later.

## Tab management

- `work_browser_open_tab` for new URLs; `work_browser_navigate` to change the active (or specified) tab.
- The user may already have tabs open — list before opening duplicates.

## Safety

- Prefer WebMCP for checkout, delete, or irreversible flows when tools exist.
- Ask the user before submitting credentials or payments if autofill is insufficient.
