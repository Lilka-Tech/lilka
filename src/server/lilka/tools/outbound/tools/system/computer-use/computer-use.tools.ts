import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

type ScreenshotCapture = {
  type: 'image';
  mimeType: 'image/png';
  data: string;
  displayIndex: number;
  fileName: string;
};

@Injectable()
export class ComputerUseToolsProvider {
  private get robot() {
    // Lazy-load to avoid crashes if native addon isn't available
    return require('@jitsi/robotjs');
  }

  // Resolved lazily (rather than promisified once at module load) so tests can
  // mock node:child_process regardless of module import order.
  private get execAsync() {
    return promisify(require('node:child_process').exec);
  }

  private get execFileAsync() {
    return promisify(require('node:child_process').execFile);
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
    };
  }

  private screenshot(): ToolDefinition {
    return {
      name: 'computer_screenshot',
      description:
        'Capture screenshots of all connected screens. Returns an array of base64-encoded PNG images immediately. Use this to see what is currently displayed on the desktop before performing actions.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {},
      },
      execute: async () => {
        const dirPath = await mkdtemp(join(tmpdir(), 'lilka-screenshot-'));
        const targetPath = join(dirPath, 'screen.png');

        try {
          await this.execFileAsync('screencapture', ['-x', '-t', 'png', targetPath]);
          const fileNames = (await readdir(dirPath)).filter((fileName) => fileName.toLowerCase().endsWith('.png')).sort((a, b) => a.localeCompare(b));

          if (fileNames.length === 0) {
            throw new Error('screencapture completed without producing a PNG file');
          }

          const captures: ScreenshotCapture[] = [];
          for (const [index, fileName] of fileNames.entries()) {
            const buffer = await readFile(join(dirPath, fileName));
            captures.push({
              type: 'image',
              mimeType: 'image/png',
              data: buffer.toString('base64'),
              displayIndex: index,
              fileName,
            });
          }

          return captures;
        } finally {
          await rm(dirPath, { recursive: true, force: true }).catch(() => {});
        }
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
      group: 'system',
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
      execute: async (args: { x: number; y: number; button?: string; clickCount?: number }) => {
        const { x, y, button = 'left', clickCount = 1 } = args;
        const robot = this.robot;
        robot.moveMouse(x, y);
        for (let i = 0; i < clickCount; i++) {
          robot.mouseClick(button);
        }
        return { action: 'click', x, y, button, clickCount };
      },
    };
  }

  private move(): ToolDefinition {
    return {
      name: 'computer_move',
      description: 'Move the mouse cursor to specific screen coordinates without clicking.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          x: { type: 'number', description: 'X coordinate on screen' },
          y: { type: 'number', description: 'Y coordinate on screen' },
        },
        required: ['x', 'y'],
      },
      execute: async (args: { x: number; y: number }) => {
        this.robot.moveMouse(args.x, args.y);
        return { action: 'move', x: args.x, y: args.y };
      },
    };
  }

  private drag(): ToolDefinition {
    return {
      name: 'computer_drag',
      description: 'Drag from one screen coordinate to another (mousedown at start, move, mouseup at end).',
      group: 'system',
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
        const robot = this.robot;
        robot.moveMouse(args.startX, args.startY);
        robot.mouseToggle('down');
        robot.moveMouse(args.endX, args.endY);
        robot.mouseToggle('up');
        return { action: 'drag', from: { x: args.startX, y: args.startY }, to: { x: args.endX, y: args.endY } };
      },
    };
  }

  private type(): ToolDefinition {
    return {
      name: 'computer_type',
      description: 'Type text at the current cursor position. Use for entering text into focused input fields.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Text to type' },
        },
        required: ['text'],
      },
      execute: async (args: { text: string }) => {
        this.robot.typeString(args.text);
        return { action: 'type', length: args.text.length };
      },
    };
  }

  private key(): ToolDefinition {
    return {
      name: 'computer_key',
      description: 'Press a keyboard key or combination. Use for shortcuts (e.g. command+c) and special keys (enter, tab, escape, etc).',
      group: 'system',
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
        this.robot.keyTap(args.key, args.modifiers ?? []);
        return { action: 'key', key: args.key, modifiers: args.modifiers ?? [] };
      },
    };
  }

  private openApp(): ToolDefinition {
    return {
      name: 'computer_open_app',
      description: 'Open a macOS application by name. The app will be launched or brought to front if already running.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Application name (e.g. "Safari", "Calculator", "Finder")' },
        },
        required: ['name'],
      },
      execute: async (args: { name: string }) => {
        await this.execAsync(`open -a "${args.name.replace(/"/g, '\\"')}"`);
        return { action: 'open_app', app: args.name };
      },
    };
  }

  private listWindows(): ToolDefinition {
    return {
      name: 'computer_list_windows',
      description: 'List all visible application windows with their names and positions. Useful to understand what is open on the desktop.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {},
      },
      execute: async () => {
        const script = `
          tell application "System Events"
            set appList to {}
            repeat with proc in (every process whose background only is false)
              set appName to name of proc
              try
                set wins to name of every window of proc
                set end of appList to {appName:appName, windows:wins}
              end try
            end repeat
            return appList
          end tell
        `;
        const { stdout } = await this.execAsync(`osascript -e '${script.replace(/'/g, "'\"'\"'")}'`);
        // Parse AppleScript output into structured format
        const lines = stdout.trim();
        return { action: 'list_windows', raw: lines };
      },
    };
  }

  private getAccessibilityTree(): ToolDefinition {
    return {
      name: 'computer_get_accessibility_tree',
      description:
        'Get the accessibility tree of the frontmost application or a specific app. Returns structured UI elements with roles, labels, positions. Prefer this over screenshot when you need to find clickable elements precisely.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          appName: {
            type: 'string',
            description: 'Application name to inspect. If omitted, uses the frontmost app.',
          },
          maxDepth: {
            type: 'number',
            description: 'Maximum depth of the tree to return. Default: 5',
          },
        },
      },
      execute: async (args: { appName?: string; maxDepth?: number }) => {
        const maxDepth = args.maxDepth ?? 5;
        const appTarget = args.appName ? `application process "${args.appName.replace(/"/g, '\\"')}"` : 'first application process whose frontmost is true';

        const script = `
use scripting additions

-- Must run its body inside "tell application System Events", not just be
-- called from within one: a top-level handler does not inherit the
-- terminology context of its caller, so accessibility vocabulary like
-- "UI elements"/"role"/"position" would otherwise fail to resolve.
on getTree(elem, depth, maxD)
  tell application "System Events"
    if depth > maxD then return {role:"...", truncated:true}
    set elemInfo to {}
    try
      set elemRole to role of elem
      set end of elemInfo to {|role|:elemRole}
    end try
    try
      set elemTitle to title of elem
      if elemTitle is not missing value and elemTitle is not "" then
        set end of elemInfo to {|title|:elemTitle}
      end if
    end try
    try
      set elemDesc to description of elem
      if elemDesc is not missing value and elemDesc is not "" then
        set end of elemInfo to {|description|:elemDesc}
      end if
    end try
    try
      set elemValue to value of elem
      if elemValue is not missing value then
        set end of elemInfo to {|value|:elemValue as text}
      end if
    end try
    try
      set {px, py} to position of elem
      set {sx, sy} to size of elem
      set end of elemInfo to {|position|:{px, py}, |size|:{sx, sy}}
    end try
    try
      set childElems to UI elements of elem
      if (count of childElems) > 0 then
        set childList to {}
        repeat with child in childElems
          set end of childList to my getTree(child, depth + 1, maxD)
        end repeat
        set end of elemInfo to {|children|:childList}
      end if
    end try
    return elemInfo
  end tell
end getTree

tell application "System Events"
  set targetProc to ${appTarget}
  set frontWin to missing value
  try
    set frontWin to window 1 of targetProc
  end try
  if frontWin is missing value then
    return "No window found"
  end if
  set tree to my getTree(frontWin, 1, ${maxDepth})
  return tree
end tell`;

        try {
          const { stdout } = await this.execAsync(`osascript -e '${script.replace(/'/g, "'\"'\"'")}'`, {
            timeout: 10000,
          });
          return { action: 'get_accessibility_tree', app: args.appName ?? 'frontmost', tree: stdout.trim() };
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : 'Failed to get accessibility tree';
          return { action: 'get_accessibility_tree', error: message };
        }
      },
    };
  }
}
