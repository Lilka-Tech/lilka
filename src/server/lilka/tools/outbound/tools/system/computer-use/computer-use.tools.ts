import { promisify } from 'node:util';
import { Injectable, Optional } from '@nestjs/common';
import { CursorOverlayPort } from '@/server/lilka/tools/domain/contracts/cursor-overlay.port';
import { COMPUTER_USE_TOOL_GROUP, type ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import type { OverlaySink } from './input/input.service';
import { createOverlaySink, inputModeForPlatform } from './input/overlay-sink';
import { resolveElementToPoint } from './perception/accessibility.provider';
import { AppPermissionPolicy } from './permissions/app-permission.policy';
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

  constructor(@Optional() factory?: ComputerUseServiceFactory, @Optional() overlayPort?: CursorOverlayPort, @Optional() permissions?: AppPermissionPolicy) {
    this.factory = factory ?? new ComputerUseServiceFactory();
    // When an overlay port is available (Electron running with the feature on),
    // build a sink that animates the virtual cursor; otherwise a no-op sink.
    this.overlay = overlayPort ? createOverlaySink(overlayPort) : {};
    this.permissions = permissions ?? new AppPermissionPolicy();
  }

  private get mode(): 'background' | 'foreground' {
    return inputModeForPlatform(this.factory.resolvedPlatform);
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
      description: 'Click at specific screen coordinates. Supports left/right/middle button and single/double/triple click.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          x: { type: 'number', description: 'X coordinate on screen' },
          y: { type: 'number', description: 'Y coordinate on screen' },
          button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Mouse button. Default: left' },
          clickCount: { type: 'number', enum: [1, 2, 3], description: 'Number of clicks. Default: 1' },
        },
        required: ['x', 'y'],
      },
      execute: async (args: { x: number; y: number; button?: 'left' | 'right' | 'middle'; clickCount?: number }) => {
        const { x, y, button = 'left', clickCount = 1 } = args;
        const input = this.factory.createInputService(this.overlay);
        await input.click({ x, y, button, clickCount });
        return { action: 'click', x, y, button, clickCount, mode: this.mode };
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
        },
        required: ['x', 'y'],
      },
      execute: async (args: { x: number; y: number }) => {
        const input = this.factory.createInputService(this.overlay);
        await input.move(args.x, args.y);
        return { action: 'move', x: args.x, y: args.y, mode: this.mode };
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
        },
        required: ['startX', 'startY', 'endX', 'endY'],
      },
      execute: async (args: { startX: number; startY: number; endX: number; endY: number }) => {
        const input = this.factory.createInputService(this.overlay);
        await input.drag(args);
        return { action: 'drag', from: { x: args.startX, y: args.startY }, to: { x: args.endX, y: args.endY }, mode: this.mode };
      },
    };
  }

  private type(): ToolDefinition {
    return {
      name: 'computer_type',
      description: 'Type text at the current cursor position. Use for entering text into focused input fields.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Text to type' },
        },
        required: ['text'],
      },
      execute: async (args: { text: string }) => {
        const input = this.factory.createInputService(this.overlay);
        input.type(args.text);
        return { action: 'type', length: args.text.length };
      },
    };
  }

  private key(): ToolDefinition {
    return {
      name: 'computer_key',
      description: 'Press a keyboard key or combination. Use for shortcuts (e.g. command+c) and special keys (enter, tab, escape, etc).',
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
        },
        required: ['key'],
      },
      execute: async (args: { key: string; modifiers?: string[] }) => {
        const input = this.factory.createInputService(this.overlay);
        input.key({ key: args.key, modifiers: args.modifiers });
        return { action: 'key', key: args.key, modifiers: args.modifiers ?? [] };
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
        let result;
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
              'Optional free-text query (matches name/value/role). When set, also returns the center coordinate of the best matching actionable element.',
          },
        },
      },
      execute: async (args: { appName?: string; maxDepth?: number; findElement?: string }) => {
        const maxDepth = args.maxDepth ?? 6;
        const perception = this.factory.createPerceptionService();
        const result = await perception.getAccessibilityTree(args.appName, maxDepth);

        if (!result.ok) {
          return { action: 'get_accessibility_tree', app: result.app, error: result.error };
        }

        const base = { action: 'get_accessibility_tree', app: result.app, tree: result.tree } as {
          action: string;
          app: string;
          tree: unknown;
          match?: { x: number; y: number; role: string; name?: string };
        };

        if (args.findElement) {
          const point = resolveElementToPoint(result.tree, args.findElement);
          if (point) {
            base.match = { x: point.x, y: point.y, role: point.node.role, name: point.node.name };
          }
        }

        return base;
      },
    };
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
        'Report the OS-level permissions Computer Use requires (macOS Screen Recording + Accessibility, or Windows foreground visibility) with setup guidance. Use this when actions fail so you can tell the user how to enable access instead of retrying blindly.',
      group: COMPUTER_USE_TOOL_GROUP,
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => {
        const platform = this.factory.resolvedPlatform;
        return {
          action: 'check_system_permissions',
          platform,
          requirements: systemPermissionRequirements(platform),
        };
      },
    };
  }
}

export { detectPlatform };
