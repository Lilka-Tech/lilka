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
 ├─ InputService ─────── InputStrategy + OverlaySink
 │    ├─ GlobalRobotStrategy (robotjs, all platforms / fallback)
 │    └─ TargetedMacStrategy (native addon: AXPress + CGEventPostToPid)
 │                         └─ CursorOverlayPort (per-cursor cursorId)
 │                              └─ CursorOverlayHttpAdapter ─POST /overlay─▶ cursor-overlay-bridge
 │                                 (env or ~/.lilka/cursor-overlay-bridge.json)   └─ translateCommand ─▶ CursorOverlay (N cursors)
 └─ AppPermissionPolicy ─ per-app allow-list (~/.lilka/computer-use-allowlist.json)
```

### Perception (AX-Tree-first)

`computer_get_accessibility_tree` is the **primary** way to locate elements.
macOS reads AXUIElement (AppleScript emitting depth-prefixed, `\u001f`-delimited
lines → `parseAxLines`); Windows reads UI Automation via PowerShell using the same
line format. Both normalize onto `AxNode { role, name, value, bounds, actionable,
children }`. `findElement` resolves a text query to a click coordinate.

On macOS with the native addon, `findElement` **also** captures a retained AX
snapshot and returns `snapshotId` + `elementId` alongside the coordinate. Pass
those to `computer_click` / `computer_type` to actuate the element directly via
the Accessibility API — no coordinate, no pointer movement. This native AX path is
independent of the AppleScript tree, so it still works when the AppleScript walk
fails (surfaced as `treeError`). Screenshots (`computer_screenshot`) are the
last-resort fallback.

### Input strategies & the virtual cursor

`InputService` delegates actuation to a pluggable `InputStrategy`:

- **`GlobalRobotStrategy`** — `@jitsi/robotjs`, synthesizes **global** HID events
  (moves the physical pointer). Used on Windows and as the universal fallback.
- **`TargetedMacStrategy`** — native macOS addon. Delivers input to a specific PID
  without warping the user's cursor, using **public** APIs only:
  - `AXUIElementPerformAction` / `AXUIElementSetAttributeValue` (AX actuation), and
  - `CGEventPostToPid` (per-PID Quartz events for coordinate clicks and keys).

`service.factory` selects `TargetedMacStrategy` when the platform is macOS and the
native addon loads; otherwise `GlobalRobotStrategy`. Before each mouse action the
overlay animates: `show → thinking → animatePath → idle`. The overlay window is
transparent, click-through (`setIgnoreMouseEvents`), always-on-top, spans all
displays, and is excluded from screenshots (`setContentProtection`).

**Reported `mode`** (in each input tool's result, additive):

| mode | meaning |
|------|---------|
| `background-ax` | AX action fired on a retained element — no coordinate, no pointer movement |
| `background-cg` | `CGEventPostToPid` to the target PID — no global pointer warp |
| `foreground-fallback` | degraded to the global robotjs path (pointer moves); `detail` says why |
| `foreground-global` | global robotjs path (Windows / no addon) |

The cascade for a click is: AX (if `snapshotId`+`elementId` given) → `CGEventPostToPid`
(coordinate-safe app + resolvable PID) → global fallback. Keyboard events always use
`CGEventPostToPid` when a PID resolves (macOS has no global keystroke filter).

**Public-API limits (by design — no private SkyLight SPI):** Chromium/Electron web
content (Chrome, Slack, VS Code, Discord, …) and canvas/game engines (Blender,
Unity, …) drop synthesized per-PID coordinate events, so those degrade to
`foreground-fallback` for clicks. AX actuation still works for their native chrome
(menus, toolbar buttons). Detection lives in `input/app-detection.ts`.

### Parallel cursors

Each overlay command carries a `cursorId` (default `'default'`), so multiple agents
can drive independent cursors at once. `CursorOverlay` keeps a map of live cursors,
assigns each a stable distinct color (the `'default'` cursor uses the system accent;
others use a palette hashed from the id), and garbage-collects cursors untouched for
5 minutes. Hiding one cursor removes only that cursor; the window closes when the
last cursor is hidden.

### Accessibility permission (macOS)

AX actuation and `CGEventPostToPid` require **Accessibility** — a TCC *runtime*
grant, not an entitlement. The user must add Lilka under System Settings → Privacy &
Security → Accessibility. Until granted, native actuation fails and the strategy
degrades to `foreground-fallback`. `computer_check_system_permissions` reports this.

### Native addon build

The addon is a Rust/napi-rs crate at `src/infrastructure/native/computer-use`
(mirrors `harness-fs`). Build with `bun run build:computer-use` →
`output/native/computer-use/computer-use.node`. `build:desktop-runtime` builds and
copies it to `runtime/native/computer-use.node`; `electron-builder` ships and signs
it. It compiles on every OS — non-macOS builds are a stub whose `isAvailable()`
returns false, so the loader (`native/mac-input.loader.ts`, which never throws)
routes those platforms to the global strategy.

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
| `computer_get_accessibility_tree` | Structured UI tree + `findElement` → coordinate and (macOS) `snapshotId`/`elementId` (primary) |
| `computer_click` / `computer_move` / `computer_drag` | Pointer input; optional `appName` (+ `snapshotId`/`elementId` for click) enables macOS background actuation |
| `computer_type` / `computer_key` | Keyboard input; optional `appName` (+ `snapshotId`/`elementId` for type) for macOS background actuation |
| `computer_open_app` | Launch/activate an app (gated by per-app permission) |
| `computer_list_windows` | List visible windows |
| `computer_request_app_permission` | Grant session/always permission for an app |
| `computer_list_app_permissions` | List always-allowed apps |
| `computer_check_system_permissions` | Report OS permission requirements + guidance |
