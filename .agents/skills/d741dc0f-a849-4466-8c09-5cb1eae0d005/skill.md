# Lilka Work Browser

Use this skill when an agent must drive the embedded Lilka Work Browser for a project: open tabs, navigate, read pages, or perform guarded actions in the same session/cookies as the user.

Install reference slug: `lilka-work-browser`. Grant the `work_browser` tool group only to agents that need browser automation.

## Runtime Requirements

- **Lilka desktop (Electron)** — the loopback bridge runs in the main process; server-only installs cannot reach Work Browser.
- **Active project workspace** — every `work_browser_*` call requires conversation scope bound to a project (`projectId`). Commands never cross projects.
- **Registered tabs** — the project Work Browser panel must register at least one live webview per session (`no_tab` until the user opens the panel and loads tabs).
- Partition isolation uses the project browser profile; agent navigation does not share cookies with the system browser.

## Interaction Order (WebMCP First)

1. `work_browser_list_tabs` — confirm which tab is active or pick `tabId`.
2. `work_browser_list_page_tools` — inspect `navigator.modelContext` tools exposed by the page.
3. When structured tools exist, prefer **`work_browser_call_page_tool`** over free-form DOM clicks.
4. Only when WebMCP is absent or insufficient, use snapshot/ref mode (below).

## WebMCP Tool Calls

- Names and argument shapes come from `work_browser_list_page_tools`; pass page arguments in the tool `arguments` object.
- Sensitive tool names matching checkout, pay, delete, submit, or purchase require **`confirm: true`** on `work_browser_call_page_tool` after explicit user approval. Without confirm, the bridge returns `webmcp_confirm_required`.
- Do not set confirm for read-only or exploratory calls.

## Snapshot and Ref Fallback

- `work_browser_snapshot` with `interactive=true` first — returns a compact accessibility tree with stable refs (`e1`, `e2`, …).
- `work_browser_click` / `work_browser_type` target refs from the latest snapshot only.
- Refs invalidate after navigation or major DOM changes; take a fresh snapshot after each action.
- Use `previousTree` when the bridge supports diffing to reduce token load on large pages.

## Screenshots

- `work_browser_screenshot` when visual confirmation, layout debugging, or non-textual state matters.
- Prefer snapshot text for routine automation; screenshots are heavier and should follow a deliberate need.

## Supporting Navigation

- `work_browser_open_tab`, `work_browser_navigate`, and tab focus helpers coordinate URLs before read/interact steps.
- Always re-list tabs after renderer-driven opens complete.

## Safety and Output

- Never assume a page tool exists until listed; never assume refs survive navigation.
- Report bridge codes (`no_tab`, `stale_webcontents`, `webmcp_confirm_required`, `execution_failed`) precisely.
- Summarize URL, tab, mode used (WebMCP vs snapshot), and evidence (snapshot excerpt or screenshot) in handoffs.