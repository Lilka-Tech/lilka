# Computer Use harness

Codex-style desktop control for Lilka: the agent sees and operates the GUI on
**macOS and Windows** with a floating virtual cursor that does not hijack the
user's real pointer.

## Feature toggle

Disabled by default. Enable with `LILKA_COMPUTER_USE_ENABLED=true`. When on, the
Electron main process creates the cursor overlay, starts a token-protected
loopback bridge, and writes `~/.lilka/cursor-overlay-bridge.json` so the (separate)
server process can drive the overlay.

## Architecture

The tools run in the NestJS server; the cursor overlay lives in the Electron main
process. They are separate OS processes, bridged over loopback HTTP.

```
server (NestJS)                              electron main
────────────────                             ─────────────
ComputerUseToolsProvider
 ├─ PerceptionService ── AX tree (primary) / screenshot (fallback)
 ├─ InputService ─────── robotjs + OverlaySink
 │                         └─ CursorOverlayPort
 │                              └─ CursorOverlayHttpAdapter ──POST /overlay──▶ cursor-overlay-bridge
 │                                 (env or ~/.lilka/cursor-overlay-bridge.json)   └─ translateCommand ─▶ CursorOverlay (transparent window)
 └─ AppPermissionPolicy ─ per-app allow-list (~/.lilka/computer-use-allowlist.json)
```

### Perception (AX-Tree-first)

`computer_get_accessibility_tree` is the **primary** way to locate elements.
macOS reads AXUIElement (AppleScript emitting depth-prefixed, `\u001f`-delimited
lines → `parseAxLines`); Windows reads UI Automation via PowerShell using the same
line format. Both normalize onto `AxNode { role, name, value, bounds, actionable,
children }`. `findElement` resolves a text query to a click coordinate. Screenshots
(`computer_screenshot`) are the fallback.

### Input & the virtual cursor

`InputService` wraps `@jitsi/robotjs` (cross-platform). Before each mouse action it
drives the overlay: `show → thinking → animatePath → idle`. The overlay window is
transparent, click-through (`setIgnoreMouseEvents`), always-on-top, spans all
displays, and is excluded from screenshots (`setContentProtection`) so the model
never sees its own cursor. The cursor color derives from the system accent, and it
wiggles while thinking.

**Input mode**: `background` on macOS, `foreground` on Windows (surfaced in each
input tool's result as `mode`). Windows has no background use in the same session —
this matches Codex's documented behavior.

> Limitation: true parallel background cursors (Codex's headline macOS feature)
> require posting synthetic events to specific windows via a native addon. robotjs
> moves the global pointer, so macOS currently degrades to a visible move announced
> through the overlay. See `input/overlay-sink.ts`.

### Permissions

Two layers, mirroring Codex:

1. **System** (`computer_check_system_permissions`): macOS needs Screen Recording +
   Accessibility; Windows needs the target app visible in the foreground.
2. **Per-app** (`AppPermissionPolicy`): the agent must be allowed to operate an app.
   `computer_request_app_permission` grants `session` or `always` (persisted).
   Terminals and Lilka itself are permanently blocked and can never be
   always-allowed. Manage the list with `computer_list_app_permissions`.

## Tools

| Tool | Purpose |
|------|---------|
| `computer_screenshot` | Capture all displays (fallback perception) |
| `computer_get_accessibility_tree` | Structured UI tree + `findElement` → coordinate (primary) |
| `computer_click` / `computer_move` / `computer_drag` | Pointer input with virtual cursor animation |
| `computer_type` / `computer_key` | Keyboard input |
| `computer_open_app` | Launch/activate an app (gated by per-app permission) |
| `computer_list_windows` | List visible windows |
| `computer_request_app_permission` | Grant session/always permission for an app |
| `computer_list_app_permissions` | List always-allowed apps |
| `computer_check_system_permissions` | Report OS permission requirements + guidance |
