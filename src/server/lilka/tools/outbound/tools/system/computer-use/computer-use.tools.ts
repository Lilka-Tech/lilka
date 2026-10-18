import { promisify } from 'node:util';
import { Injectable, Optional } from '@nestjs/common';
import { CursorOverlayPort } from '@/server/lilka/tools/domain/contracts/cursor-overlay.port';
import { COMPUTER_USE_TOOL_GROUP, type ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import type { OverlaySink } from './input/input.service';
import type { InputTarget } from './input/input.strategy';
import { createOverlaySink } from './input/overlay-sink';
import { createPgrepPidResolver } from './input/pid-resolver';
import type { PidResolver } from './input/targeted-mac.strategy';
import { parseAxSnapshot, resolveAxElement } from './native/ax-snapshot';
import { resolveElementToPoint } from './perception/accessibility.provider';
import { AppPermissionPolicy, isBlockedApp } from './permissions/app-permission.policy';
import { readObservedSystemPermissions } from './permissions/system-permission-observer';
import { systemPermissionRequirements } from './permissions/system-permission.check';
import { detectPlatform } from './platform';
import { ComputerUseServiceFactory } from './service.factory';
import type { ScreenshotCapture } from './types';

/**
 * Computer Use tools: let the agent see and operate the desktop GUI.
 *
 * Architecture (see ./service.factory, ./perception, ./input):
 *  - Perception is AX-Tree-first (structured, precise) with screenshot fallback.
 *  - Input is unified via robotjs (cross-platform) behind InputService, which
 *    drives the virtual cursor overlay: before each mouse action the floating
 *    cursor animates to the target and shows a "thinking" state.
 *  - Input mode is background on macOS / foreground on Windows (see overlay-sink).
 *  - Platform (macOS / Windows) is resolved at runtime.
 *
 * Output shapes of the mouse/keyboard/open-app tools are kept stable for
 * backward compatibility with existing consumers and tests (the `mode` field is
 * additive).
 */
@Injectable()
export class ComputerUseToolsProvider {
  private readonly factory: ComputerUseServiceFactory;
  private readonly overlay: OverlaySink;
  private readonly permissions: AppPermissionPolicy;
  private readonly pidResolver: PidResolver;

  constructor(
    @Optional() factory?: ComputerUseServiceFactory,
    @Optional() overlayPort?: CursorOverlayPort,
    @Optional() permissions?: AppPermissionPolicy,
    @Optional() cursorId?: string,
  ) {
    this.factory = factory ?? new ComputerUseServiceFactory();
    // When an overlay port is available (Electron running with the feature on),
    // build a sink that animates the virtual cursor tagged with this provider's
    // cursorId (one per agent/task for parallel cursors); otherwise a no-op sink.
    this.overlay = overlayPort ? createOverlaySink(overlayPort, cursorId ?? 'default') : {};
    this.permissions = permissions ?? new AppPermissionPolicy();
    this.pidResolver = createPgrepPidResolver();
  }

  /**
   * Build an InputTarget from tool args so the macOS targeted strategy can
   * prefer AX/background actuation. On other platforms/strategies these are
   * simply ignored (the global strategy takes only coordinates).
   */
  private targetFrom(args: { appName?: string; snapshotId?: number; elementId?: number }): InputTarget | undefined {
    if (args.appName === undefined && args.snapshotId === undefined && args.elementId === undefined) return undefined;
    const target: InputTarget = {};
    if (args.appName !== undefined) target.appName = args.appName;
    if (args.snapshotId !== undefined) target.snapshotId = args.snapshotId;
    if (args.elementId !== undefined) target.elementId = args.elementId;
    return target;
  }

  /**
   * Enforce the per-app deny-list before any targeted (macOS) actuation. When an
   * `appName` is supplied and it is blocked (terminals, Lilka itself), return a
   * structured error the tool surfaces instead of actuating. No `appName` means
   * the legacy coordinate path, which is not app-scoped and stays unchanged.
   */
  /**
   * Enforce the per-app deny-list before any actuation.
   *
   * - With an `appName`: block if that app is deny-listed (terminals, Lilka).
   * - Without an `appName` (legacy coordinate path): a coordinate click hits
   *   whatever is frontmost, so resolve the frontmost app and block if IT is
   *   deny-listed. This closes the bypass where the model could drive a terminal
   *   or Lilka itself simply by omitting `appName`.
   *
   * Best-effort on the frontmost lookup: if it can't be resolved, we do not block
   * the anonymous path (fail-open only for the *unknown* case, never for a known
   * blocked app). Frontmost ≠ the exact window under the point, but it is the app
   * that will receive a global coordinate click.
   */
  private async denyTargeted(appName: string | undefined): Promise<{ error: string; blocked: true } | null> {
    if (appName) {
      const decision = this.permissions.check(appName);
      if (!decision.allowed && decision.reason === 'blocked') {
        return { error: `Computer Use is not allowed to operate "${appName}" (terminals and Lilka itself are blocked for security).`, blocked: true };
      }
      return null;
    }
    const frontmost = await this.resolveFrontmostApp();
    if (frontmost && isBlockedApp(frontmost)) {
      return {
        error: `Computer Use is not allowed to operate the frontmost app "${frontmost}" (terminals and Lilka itself are blocked for security).`,
        blocked: true,
      };
    }
    return null;
  }

  /** Frontmost app name (macOS) for the anonymous coordinate path; null if unknown. */
  private async resolveFrontmostApp(): Promise<string | null> {
    if (this.factory.resolvedPlatform !== 'macos') return null;
    try {
      const { stdout } = (await this.execAsync(
        `osascript -e 'tell application "System Events" to get name of first application process whose frontmost is true'`,
        { timeout: 3000 },
      )) as { stdout: string };
      const name = stdout.trim();
      return name.length > 0 ? name : null;
    } catch {
      return null;
    }
  }

  // Resolved lazily so tests can mock node:child_process regardless of import order.
  private get execAsync() {
    return promisify(require('node:child_process').exec);
  }

  build(): Record<string, ToolDefinition> {
    return {
      computer_screenshot: this.screenshot(),
      computer_click: this.click(),
      computer_move: this.move(),
      computer_drag: this.drag(),
      computer_type: this.type(),
      computer_key: this.key(),
      computer_open_app: this.openApp(),
      computer_list_windows: this.listWindows(),
      computer_get_accessibility_tree: this.getAccessibilityTree(),
      computer_request_app_permission: this.requestAppPermission(),
      computer_list_app_permissions: this.listAppPermissions(),
      computer_check_system_permissions: this.checkSystemPermissions(),
    };
  }

  private screenshot(): ToolDefinition {
    return {
      name: 'computer_screenshot',
      description:
        'Capture screenshots of all connected screens. Returns an array of base64-encoded PNG images immediately. Prefer computer_get_accessibility_tree for locating elements precisely; use screenshots to see what is currently displayed.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {},
      },
      execute: async () => {
        const perception = this.factory.createPerceptionService();
        return perception.screenshot();
      },
      toModelOutput: ({ output }: { toolCallId: string; input: unknown; output: unknown }) => {
        const screenshots = Array.isArray(output)
          ? (output as ScreenshotCapture[])
          : output && typeof output === 'object' && 'data' in output
            ? [output as ScreenshotCapture]
            : [];

        return {
          type: 'content',
          value: screenshots.map((screenshot) => ({ type: 'file-data', data: screenshot.data, mediaType: screenshot.mimeType })),
        };
      },
    };
  }

  private click(): ToolDefinition {
    return {
      name: 'computer_click',
      description:
        'Click at specific screen coordinates. Supports left/right/middle button and single/double/triple click. On macOS you may pass `appName` (and optionally `snapshotId`+`elementId` from computer_get_accessibility_tree findElement) to actuate the app in the background without moving the physical cursor.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          x: { type: 'number', description: 'X coordinate on screen' },
          y: { type: 'number', description: 'Y coordinate on screen' },
          button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Mouse button. Default: left' },
          clickCount: { type: 'number', enum: [1, 2, 3], description: 'Number of clicks. Default: 1' },
          appName: { type: 'string', description: 'Target app (macOS background actuation). Enables clicking without moving the physical cursor.' },
          snapshotId: { type: 'number', description: 'Accessibility snapshot id from computer_get_accessibility_tree (macOS AX actuation).' },
          elementId: { type: 'number', description: 'Accessibility element id from computer_get_accessibility_tree (macOS AX actuation).' },
        },
        required: ['x', 'y'],
      },
      execute: async (args: {
        x: number;
        y: number;
        button?: 'left' | 'right' | 'middle';
        clickCount?: number;
        appName?: string;
        snapshotId?: number;
        elementId?: number;
      }) => {
        const { x, y, button = 'left', clickCount = 1 } = args;
        const denied = await this.denyTargeted(args.appName);
        if (denied) return { action: 'click', x, y, button, clickCount, ...denied };
        const input = this.factory.createInputService(this.overlay);
        const result = await input.click({ x, y, button, clickCount }, this.targetFrom(args));
        return { action: 'click', x, y, button, clickCount, mode: result.mode, ...(result.detail ? { detail: result.detail } : {}) };
      },
    };
  }

  private move(): ToolDefinition {
    return {
      name: 'computer_move',
      description: 'Move the mouse cursor to specific screen coordinates without clicking.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          x: { type: 'number', description: 'X coordinate on screen' },
          y: { type: 'number', description: 'Y coordinate on screen' },
          appName: { type: 'string', description: 'Target app (macOS background actuation).' },
        },
        required: ['x', 'y'],
      },
      execute: async (args: { x: number; y: number; appName?: string }) => {
        const denied = await this.denyTargeted(args.appName);
        if (denied) return { action: 'move', x: args.x, y: args.y, ...denied };
        const input = this.factory.createInputService(this.overlay);
        const result = await input.move(args.x, args.y, this.targetFrom(args));
        return { action: 'move', x: args.x, y: args.y, mode: result.mode, ...(result.detail ? { detail: result.detail } : {}) };
      },
    };
  }

  private drag(): ToolDefinition {
    return {
      name: 'computer_drag',
      description: 'Drag from one screen coordinate to another (mousedown at start, move, mouseup at end).',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          startX: { type: 'number', description: 'Start X coordinate' },
          startY: { type: 'number', description: 'Start Y coordinate' },
          endX: { type: 'number', description: 'End X coordinate' },
          endY: { type: 'number', description: 'End Y coordinate' },
          appName: { type: 'string', description: 'Target app (macOS background actuation).' },
        },
        required: ['startX', 'startY', 'endX', 'endY'],
      },
      execute: async (args: { startX: number; startY: number; endX: number; endY: number; appName?: string }) => {
        const denied = await this.denyTargeted(args.appName);
        if (denied) return { action: 'drag', from: { x: args.startX, y: args.startY }, to: { x: args.endX, y: args.endY }, ...denied };
        const input = this.factory.createInputService(this.overlay);
        const result = await input.drag(args, this.targetFrom(args));
        return {
          action: 'drag',
          from: { x: args.startX, y: args.startY },
          to: { x: args.endX, y: args.endY },
          mode: result.mode,
          ...(result.detail ? { detail: result.detail } : {}),
        };
      },
    };
  }

  private type(): ToolDefinition {
    return {
      name: 'computer_type',
      description:
        'Type text at the current cursor position. Use for entering text into focused input fields. On macOS you may pass `appName` to type in the background. If you also pass `snapshotId`+`elementId` of a text field (from computer_get_accessibility_tree), the field value is SET (replaced) via the accessibility API — this overwrites existing content, does not append, and may skip per-keystroke input events (validation/masks). Omit snapshotId/elementId to send real keystrokes instead.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Text to type' },
          appName: { type: 'string', description: 'Target app (macOS background actuation).' },
          snapshotId: { type: 'number', description: 'Accessibility snapshot id (macOS AX set-value).' },
          elementId: { type: 'number', description: 'Accessibility element id of the text field (macOS AX set-value).' },
        },
        required: ['text'],
      },
      execute: async (args: { text: string; appName?: string; snapshotId?: number; elementId?: number }) => {
        const denied = await this.denyTargeted(args.appName);
        if (denied) return { action: 'type', length: args.text.length, ...denied };
        const input = this.factory.createInputService(this.overlay);
        const result = await input.type(args.text, this.targetFrom(args));
        return { action: 'type', length: args.text.length, mode: result.mode, ...(result.detail ? { detail: result.detail } : {}) };
      },
    };
  }

  private key(): ToolDefinition {
    return {
      name: 'computer_key',
      description:
        'Press a keyboard key or combination. Use for shortcuts (e.g. command+c) and special keys (enter, tab, escape, etc). On macOS pass `appName` to send the key to that app in the background.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            description: 'Key to press: a-z, 0-9, enter, tab, escape, space, backspace, delete, up, down, left, right, home, end, pageup, pagedown, f1-f12',
          },
          modifiers: {
            type: 'array',
            items: { type: 'string', enum: ['command', 'control', 'alt', 'shift'] },
            description: 'Modifier keys to hold while pressing the key',
          },
          appName: { type: 'string', description: 'Target app (macOS background actuation).' },
        },
        required: ['key'],
      },
      execute: async (args: { key: string; modifiers?: string[]; appName?: string }) => {
        const denied = await this.denyTargeted(args.appName);
        if (denied) return { action: 'key', key: args.key, modifiers: args.modifiers ?? [], ...denied };
        const input = this.factory.createInputService(this.overlay);
        const result = await input.key({ key: args.key, modifiers: args.modifiers }, this.targetFrom(args));
        return { action: 'key', key: args.key, modifiers: args.modifiers ?? [], mode: result.mode, ...(result.detail ? { detail: result.detail } : {}) };
      },
    };
  }

  private openApp(): ToolDefinition {
    return {
      name: 'computer_open_app',
      description: 'Open an application by name. The app will be launched or brought to front if already running.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Application name (e.g. "Safari", "Calculator", "Finder", "Notepad")' },
        },
        required: ['name'],
      },
      execute: async (args: { name: string }) => {
        const decision = this.permissions.check(args.name);
        if (!decision.allowed) {
          if (decision.reason === 'blocked') {
            return {
              action: 'open_app',
              app: args.name,
              error: `Computer Use is not allowed to operate "${args.name}" (terminals and Lilka itself are blocked for security).`,
            };
          }
          return {
            action: 'open_app',
            app: args.name,
            permissionRequired: true,
            error: `Permission required to use "${args.name}". Call computer_request_app_permission with grant "session" or "always" first.`,
          };
        }

        const platform = this.factory.resolvedPlatform;
        if (platform === 'windows') {
          await this.execAsync(`start "" "${args.name.replace(/"/g, '')}"`);
        } else {
          await this.execAsync(`open -a "${args.name.replace(/"/g, '\\"')}"`);
        }
        return { action: 'open_app', app: args.name };
      },
    };
  }

  private listWindows(): ToolDefinition {
    return {
      name: 'computer_list_windows',
      description: 'List all visible application windows with their names and positions. Useful to understand what is open on the desktop.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {},
      },
      execute: async () => {
        const platform = this.factory.resolvedPlatform;
        if (platform === 'windows') {
          const { stdout } = await this.execAsync(
            `powershell.exe -NoProfile -NonInteractive -Command "Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object ProcessName, MainWindowTitle | Format-Table -HideTableHeaders | Out-String"`,
          );
          return { action: 'list_windows', raw: (stdout as string).trim() };
        }
        const script = `
          tell application "System Events"
            set appList to {}
            repeat with proc in (get every application process)
              try
                if background only of proc is false then
                  set appName to name of proc
                  set wins to name of every window of proc
                  set end of appList to {appName:appName, windows:wins}
                end if
              end try
            end repeat
            return appList
          end tell
        `;
        const command = `osascript -e '${script.replace(/'/g, "'\"'\"'")}'`;
        let result: { stdout: string; stderr: string };
        try {
          result = await this.execAsync(command);
        } catch (error) {
          // System Events can invalidate its process collection while an app exits.
          // Retry that specific stale-index error once; permission and persistent errors remain visible.
          const detail = error instanceof Error ? error.message : String(error);
          if (!detail.includes('(-1719)')) throw error;
          result = await this.execAsync(command);
        }
        const { stdout } = result;
        return { action: 'list_windows', raw: (stdout as string).trim() };
      },
    };
  }

  private getAccessibilityTree(): ToolDefinition {
    return {
      name: 'computer_get_accessibility_tree',
      description:
        'Get the structured accessibility tree of an application (macOS AXUIElement / Windows UI Automation). Returns normalized UI elements with role, name, value, screen bounds, and whether each is actionable. This is the PRIMARY way to locate clickable elements precisely — prefer it over screenshots. Optionally resolve a specific element by text via `findElement` to get a ready-to-click coordinate.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          appName: {
            type: 'string',
            description: 'Application name to inspect. If omitted, uses the frontmost app.',
          },
          maxDepth: {
            type: 'number',
            description: 'Maximum depth of the tree to return. Default: 6',
          },
          findElement: {
            type: 'string',
            description:
              'Optional free-text query (matches name/value/role). When set, also returns the best matching actionable element: its center coordinate and, on macOS with the native addon, a `snapshotId`+`elementId` you can pass to computer_click/computer_type for background AX actuation (no pointer movement).',
          },
        },
      },
      execute: async (args: { appName?: string; maxDepth?: number; findElement?: string }) => {
        const maxDepth = args.maxDepth ?? 6;
        const perception = this.factory.createPerceptionService();
        const result = await perception.getAccessibilityTree(args.appName, maxDepth);

        // Native AX resolution is independent of (and often richer than) the
        // AppleScript perception tree, so attempt it whenever a query is given —
        // even if the AppleScript walk failed — so AX actuation still works.
        const ax = args.findElement ? this.resolveAxTarget(args.appName, args.findElement) : null;

        if (!result.ok) {
          if (ax) {
            return {
              action: 'get_accessibility_tree',
              app: result.app,
              treeError: result.error,
              match: { x: ax.x, y: ax.y, role: ax.role, name: ax.name, snapshotId: ax.snapshotId, elementId: ax.elementId },
            };
          }
          return { action: 'get_accessibility_tree', app: result.app, error: result.error };
        }

        const base = { action: 'get_accessibility_tree', app: result.app, tree: result.tree } as {
          action: string;
          app: string;
          tree: unknown;
          match?: { x: number; y: number; role: string; name?: string; snapshotId?: number; elementId?: number };
        };

        if (args.findElement) {
          const point = resolveElementToPoint(result.tree, args.findElement);
          if (point) {
            base.match = { x: point.x, y: point.y, role: point.node.role, name: point.node.name };
          }
          if (ax) {
            base.match = { ...(base.match ?? { x: ax.x, y: ax.y, role: ax.role, name: ax.name }), snapshotId: ax.snapshotId, elementId: ax.elementId };
          }
        }

        return base;
      },
    };
  }

  /**
   * macOS-only: capture a native AX snapshot of `appName` and resolve `query`
   * to a retained `elementId`. Returns null when the addon is unavailable, no
   * app name/PID is known, or nothing matches. The snapshot is retained in the
   * addon (TTL-GC'd) so a subsequent computer_click can AXPress the element.
   */
  private resolveAxTarget(
    appName: string | undefined,
    query: string,
  ): { snapshotId: number; elementId: number; x: number; y: number; role: string; name?: string } | null {
    const native = this.factory.getNativeAddon();
    if (!native || !appName) return null;
    const pid = this.pidResolver(appName);
    if (pid === null) return null;
    try {
      const snapshot = parseAxSnapshot(native.getAxElements(pid, 16));
      if (!snapshot) return null;
      const element = resolveAxElement(snapshot, query);
      if (!element) {
        native.releaseSnapshot(snapshot.snapshotId);
        return null;
      }
      const b = element.bounds;
      const x = b ? Math.round(b.x + b.width / 2) : 0;
      const y = b ? Math.round(b.y + b.height / 2) : 0;
      return { snapshotId: snapshot.snapshotId, elementId: element.elementId, x, y, role: element.role, name: element.name };
    } catch {
      return null;
    }
  }

  private requestAppPermission(): ToolDefinition {
    return {
      name: 'computer_request_app_permission',
      description:
        'Request permission to operate a specific app with Computer Use. Grant "session" allows it until Lilka restarts; grant "always" persists it to the always-allowed list. Terminals and Lilka itself are always blocked. Call this before operating an app the user has not already approved.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          appName: { type: 'string', description: 'Application name to request permission for.' },
          grant: { type: 'string', enum: ['session', 'always'], description: 'Scope of the grant. Default: session.' },
        },
        required: ['appName'],
      },
      execute: async (args: { appName: string; grant?: 'session' | 'always' }) => {
        const grant = args.grant ?? 'session';
        const ok = grant === 'always' ? this.permissions.alwaysAllow(args.appName) : this.permissions.allowForSession(args.appName);
        if (!ok) {
          return { action: 'request_app_permission', app: args.appName, granted: false, reason: 'blocked' };
        }
        return { action: 'request_app_permission', app: args.appName, granted: true, grant };
      },
    };
  }

  private listAppPermissions(): ToolDefinition {
    return {
      name: 'computer_list_app_permissions',
      description: 'List the apps currently on the Computer Use always-allowed list.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => {
        return { action: 'list_app_permissions', alwaysAllowed: this.permissions.listAlwaysAllowed() };
      },
    };
  }

  private checkSystemPermissions(): ToolDefinition {
    return {
      name: 'computer_check_system_permissions',
      description:
        'Observe desktop OS permission states without requesting access, and report separate setup guidance. Unknown or unsupported is not approval. Per-app and session authorization remain independent.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => {
        const platform = this.factory.resolvedPlatform;
        return {
          action: 'check_system_permissions',
          platform,
          observation: await readObservedSystemPermissions(),
          requirements: systemPermissionRequirements(platform),
        };
      },
    };
  }
}

export { detectPlatform };
