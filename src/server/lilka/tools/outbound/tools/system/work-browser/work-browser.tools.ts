import { Injectable } from '@nestjs/common';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { type ToolDefinition, WORK_BROWSER_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { type WorkBrowserToolFailure, workBrowserBridgeUnavailable, wrapWorkBrowserError } from './work-browser-tool-result';

function requireProjectId(scope?: { projectId?: string | null }, args?: { __activeProjectId?: string | null }): string {
  const projectId = args?.__activeProjectId ?? scope?.projectId ?? null;
  if (!projectId || !String(projectId).trim()) {
    throw Object.assign(new Error('Work Browser tools require an active project workspace'), { code: 'project_required' });
  }
  return String(projectId).trim();
}

async function runBrowserTool<T>(browser: WorkBrowserPort, task: () => Promise<T>): Promise<T | Record<string, unknown>> {
  try {
    return await task();
  } catch (error) {
    return wrapWorkBrowserError(error);
  }
}

@Injectable()
export class WorkBrowserToolsProvider {
  constructor(private readonly workBrowser: WorkBrowserPort) {}

  build(): Record<string, ToolDefinition> {
    const browser = this.workBrowser;
    const guard = (): WorkBrowserToolFailure | null => {
      if (!browser.isAvailable()) return workBrowserBridgeUnavailable();
      return null;
    };

    const projectProps = {
      tabId: { type: 'string', description: 'Optional browser tab id from work_browser_list_tabs. Defaults to the active tab.' },
    };

    return {
      work_browser_list_tabs: {
        name: 'work_browser_list_tabs',
        description: 'List tabs in the project-scoped Lilka Work Browser (same cookies/session as the user). Use before navigating or reading a specific page.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: { type: 'object', properties: {} },
        execute: async (_args: Record<string, unknown>, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, _args as { __activeProjectId?: string });
          return runBrowserTool(browser, () => browser.listTabs(projectId));
        },
      },
      work_browser_open_tab: {
        name: 'work_browser_open_tab',
        description: 'Open a URL in a new Work Browser tab for the active project.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Absolute http(s) URL to open.' },
            activate: { type: 'boolean', description: 'Whether to focus the new tab. Default true.' },
          },
          required: ['url'],
        },
        execute: async (args: { url: string; activate?: boolean; __activeProjectId?: string }, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.openTab(projectId, args.url, args.activate !== false));
        },
      },
      work_browser_focus_tab: {
        name: 'work_browser_focus_tab',
        description: 'Focus an existing Work Browser tab by tabId (from work_browser_list_tabs).',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: { tabId: { type: 'string' } },
          required: ['tabId'],
        },
        execute: async (args: { tabId: string; __activeProjectId?: string }, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.focusTab(projectId, args.tabId));
        },
      },
      work_browser_navigate: {
        name: 'work_browser_navigate',
        description: 'Navigate an existing Work Browser tab to a URL.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Absolute http(s) URL.' },
            ...projectProps,
          },
          required: ['url'],
        },
        execute: async (args: { url: string; tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.navigate(projectId, args.url, args.tabId));
        },
      },
      work_browser_snapshot: {
        name: 'work_browser_snapshot',
        description:
          'Read the page through a compact accessibility tree with opaque generation-scoped ref ids. Prefer interactive=true first. Pass previousTree to receive a diff. Take a fresh snapshot after each action.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            interactive: { type: 'boolean', description: 'When true, list mostly interactive elements only.' },
            selector: { type: 'string', description: 'Optional CSS selector to scope the snapshot subtree.' },
            previousTree: { type: 'string', description: 'Prior snapshot tree; when set, response includes a line diff.' },
            ...projectProps,
          },
        },
        execute: async (
          args: { tabId?: string; interactive?: boolean; selector?: string; previousTree?: string; __activeProjectId?: string },
          _signal,
          scope,
        ) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () =>
            browser.snapshot(projectId, {
              tabId: args.tabId,
              interactive: args.interactive,
              selector: args.selector,
              previousTree: args.previousTree,
            }),
          );
        },
      },
      work_browser_screenshot: {
        name: 'work_browser_screenshot',
        description: 'Capture a PNG screenshot of the Work Browser tab for visual verification.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            annotate: { type: 'boolean', description: 'When true, stamps interactive refs before capture (best-effort).' },
            ...projectProps,
          },
        },
        execute: async (args: { tabId?: string; annotate?: boolean; __activeProjectId?: string }, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.screenshot(projectId, { tabId: args.tabId, annotate: args.annotate }));
        },
        toModelOutput: ({ output }) => {
          const data = output as { mimeType?: string; dataUrl?: string; error?: string };
          if (data?.error) return { type: 'text', value: JSON.stringify(output) };
          if (!data?.dataUrl?.startsWith('data:image/')) return { type: 'text', value: JSON.stringify(output) };
          return { type: 'content', value: [{ type: 'image', data: data.dataUrl.split(',')[1] ?? '', mimeType: 'image/png' }] };
        },
      },
      work_browser_click: {
        name: 'work_browser_click',
        description:
          'Click an element using an exact opaque ref from the latest snapshot for this tab. Old or foreign refs are rejected; take a new snapshot to recover.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: { ref: { type: 'string' }, ...projectProps },
          required: ['ref'],
        },
        execute: async (args: { ref: string; tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.click(projectId, args.ref, args.tabId));
        },
      },
      work_browser_type: {
        name: 'work_browser_type',
        description:
          'Set text only on an enabled text input, textarea or contenteditable using the exact latest snapshot ref. Stale refs and containers are rejected without mutation. Optionally submit the owning form.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            ref: { type: 'string' },
            text: { type: 'string' },
            submit: { type: 'boolean' },
            ...projectProps,
          },
          required: ['ref', 'text'],
        },
        execute: async (args: { ref: string; text: string; submit?: boolean; tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.type(projectId, args.ref, args.text, { tabId: args.tabId, submit: args.submit }));
        },
      },
      work_browser_list_page_tools: {
        name: 'work_browser_list_page_tools',
        description:
          'List native WebMCP tools registered by the current document. Requires explicit desktop WebMCP opt-in and restart. Chromium modelContextTesting provides discovery; unavailable/disabled reasons require DOM fallback. Never inject a replacement API. Prefer these structured tools when available.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: { type: 'object', properties: { ...projectProps } },
        execute: async (args: { tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.listPageTools(projectId, args.tabId));
        },
      },
      work_browser_call_page_tool: {
        name: 'work_browser_call_page_tool',
        description:
          'Invoke a WebMCP tool registered on the active page by name with JSON arguments. Sensitive tools (checkout, pay, delete, …) require confirm=true.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Tool name from work_browser_list_page_tools.' },
            arguments: { type: 'object', description: 'Arguments matching the tool input schema.' },
            confirm: { type: 'boolean', description: 'Required true for sensitive WebMCP tools after user approval.' },
            ...projectProps,
          },
          required: ['name'],
        },
        execute: async (
          args: {
            name: string;
            arguments?: Record<string, unknown>;
            confirm?: boolean;
            tabId?: string;
            __activeProjectId?: string;
          },
          _signal,
          scope,
        ) => {
          const unavailable = guard();
          if (unavailable) return unavailable;
          const projectId = requireProjectId(scope, args);
          return runBrowserTool(browser, () => browser.callPageTool(projectId, args.name, args.arguments ?? {}, { tabId: args.tabId, confirm: args.confirm }));
        },
      },
    };
  }
}
