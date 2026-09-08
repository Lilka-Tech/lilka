# Computer Use — Manual validation checklist (macOS)

Automated tests cover the strategy cascade, native key mapping, AX snapshot
lifecycle, factory selection, parallel cursors, and packaging. This checklist
covers what only a human on a real, TCC-granted machine can confirm: that events
actually reach real apps in the expected `mode`, and that the physical pointer is
not hijacked.

## Prerequisites

1. Build the addon and runtime: `bun run build:computer-use` (dev) — the app
   bundles it automatically via `bun run build:desktop-runtime`.
2. Enable the feature: `LILKA_COMPUTER_USE_ENABLED=true`.
3. Grant **Accessibility** to Lilka (or your terminal, if running from source):
   System Settings → Privacy & Security → Accessibility. Without it, everything
   degrades to `foreground-fallback`.
4. (Optional) `LILKA_COMPUTER_USE_DEBUG=true` to log strategy decisions to stderr.
5. Confirm trust: `computer_check_system_permissions` should list Accessibility.

## Per-app expectations

For each app: open it, run `computer_get_accessibility_tree` with `appName` +
`findElement`, then `computer_click` (passing `appName` and, when returned,
`snapshotId`/`elementId`). Verify (a) the action lands and (b) your physical mouse
does **not** move for background modes.

| App | Type | Expected click `mode` | Notes |
|-----|------|----------------------|-------|
| Calculator | AppKit | `background-ax` | Buttons expose AX actions; display updates, pointer still |
| Notes | AppKit | `background-ax` / `background-cg` | AX for buttons; typing via `background-cg` or AX set-value |
| Finder | AppKit | `background-ax` / `background-cg` | Toolbar/sidebar via AX |
| Music | AppKit | `background-ax` / `background-cg` | Transport buttons via AX |
| System Settings | AppKit | `background-ax` | Panes/toggles via AX |
| Safari (chrome UI) | AppKit chrome | `background-ax` for toolbar; web content coordinate may need AX | Address bar/buttons via AX |
| Google Chrome | Chromium | `foreground-fallback` for web-content clicks | AX still works for menus/toolbar; coordinate clicks degrade (documented) |
| Slack | Electron | `foreground-fallback` for web content | Detail should mention `slack` |
| VS Code | Electron | `foreground-fallback` for editor content | AX works for some native chrome |
| Blender | Canvas | `foreground-fallback` | Canvas engines filter per-pid events |

Keyboard: `computer_key` / `computer_type` with `appName` should report
`background-cg` even for Chrome/Slack (macOS has no global keystroke filter).

## Pointer-hijack check

1. Park your physical cursor in a corner.
2. Run several `computer_click` on Calculator (AppKit) with `appName: 'Calculator'`.
3. Confirm the clicks register **and** the physical cursor did not jump to the
   click coordinates (background modes must not warp the pointer). Only
   `foreground-fallback`/`foreground-global` are allowed to move it.

## Parallel cursors

1. Start two agents/tasks operating two different AppKit apps (e.g. Calculator and
   Notes) at the same time, each with a distinct `cursorId`.
2. Confirm the overlay shows **two** cursors with **distinct colors** animating
   independently, and neither hijacks your physical pointer.
3. When one task ends (its cursor is hidden), the other remains; the overlay window
   only disappears once both are gone.

## Deny-list

1. `computer_click` with `appName: 'Terminal'` (or iTerm/PowerShell) must return
   `{ blocked: true }` and never post any event.

## Failure / degradation

1. Revoke Accessibility, then click an AppKit app with `appName`: it should degrade
   to `foreground-fallback` (pointer moves), and `computer_check_system_permissions`
   should flag Accessibility. Re-grant to restore background modes.
